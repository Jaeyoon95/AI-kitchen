"""Fit the two POS models with separate, reproducible synthetic scenarios."""

import argparse
import hashlib
import json
import math
from pathlib import Path

import numpy as np
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler


HERE = Path(__file__).resolve().parent
WEB = HERE.parent / "web" / "dist"
MENU = {"tteok": (8, 2), "soup": (6, 1), "side": (3, 1)}
KITCHEN = ["quantity", "soup", "side", "pressure"]
DELIVERY = ["distance_km", "traffic_index", "rain", "stops_before_dropoff", "peak", "weekend", "snow"]
ROUNDS = (600, 2400, 7200)


def kitchen_row(rng, stress):
    menu = rng.choice(list(MENU), p=(.54, .23, .23))
    quantity = int(rng.choice(range(1, 10), p=(.46, .23, .12, .07, .045, .03, .02, .015, .01)))
    staff = int(rng.integers(1, 7))
    stations = int(rng.integers(1, 7))
    pending = int(min(99, rng.poisson(12 if stress else 4) + rng.binomial(45, .12 if stress else .025)))
    x = {"menu": str(menu), "quantity": quantity, "pending": pending, "staff": staff, "stations": stations}
    base, factors = kitchen_factors(x)
    p, q = factors["pressure"], factors["quantity"]
    interruptions = rng.binomial(2, .22 + .03 * p) * rng.uniform(.4, 1.5)
    large_batch = q * {"tteok": .30, "soup": .45, "side": .13}[menu]
    load = p * (.45 if menu == "side" else .82) + .055 * p**2 + .09 * p * q
    label = max(1., base + large_batch + load + interruptions + rng.normal(0, 1 + .14 * p))
    return x, label


def kitchen_factors(x):
    q = x["quantity"] - 1
    capacity = min(x["staff"], x["stations"]) if x["menu"] == "side" else x["stations"]
    p = min(6, x["pending"] / capacity)
    base, extra = MENU[x["menu"]]
    soup, side = int(x["menu"] == "soup"), int(x["menu"] == "side")
    return base + extra * q, {"quantity": q, "soup": soup, "side": side, "pressure": p,
                              "pressure_sq": p * p, "batch_load": q * p,
                              "side_load": side * p, "soup_batch": soup * q, "side_batch": side * q}


def delivery_row(rng, stress):
    distance = round(float(np.clip(rng.gamma(2.1, 1.9 if stress else 1.45), .1, 50)), 1)
    traffic = int(rng.choice([0, 1, 2], p=(.09, .34, .57) if stress else (.38, .44, .18)))
    weather = rng.random()
    rain_rate, snow_rate = (.50, .18) if stress else (.21, .06)
    rain = int(weather < rain_rate)
    snow = int(rain_rate <= weather < rain_rate + snow_rate)
    stops = int(min(20, rng.poisson(1.7 if stress else .65)))
    peak = int(rng.random() < (.81 if stress else .36))
    weekend = int(rng.random() < .29)
    x = dict(zip(DELIVERY, (distance, traffic, rain, stops, peak, weekend, snow)))
    turnaround = rng.gamma(1.8, .55) + stops * (2.7 + rng.uniform(0, 1.45))
    minutes_per_km = 2.34 + .54 * traffic + .22 * rain + .60 * snow
    traffic_lights = rng.binomial(2 + int(distance), .26 + .11 * traffic) * rng.uniform(.2, 1.4)
    label = (2.1 + turnaround + distance * minutes_per_km + traffic_lights + 1.25 * rain + 2.8 * snow
             + .9 * peak + .82 * traffic * peak + .42 * weekend + rng.normal(0, 1.2 + .14 * distance))
    return x, max(1., label)


def delivery_factors(x):
    d, t, rain, _, peak, _, snow = (x[k] for k in DELIVERY)
    return 0, {**x, "distance_traffic": d * t, "traffic_peak": t * peak,
               "distance_rain": d * rain, "distance_snow": d * snow, "distance_sq": d * d}


def samples(generator, size, seed, stress_share):
    rng = np.random.default_rng(seed)
    return [generator(rng, rng.random() < stress_share) for _ in range(size)]


def predict(artifact, x, factorer, kitchen):
    base, factors = factorer(x)
    raw = max(1., base + artifact["intercept"] + sum(c * factors[k] for k, c in
              zip(artifact["features"], artifact["coefficients"])))
    return math.ceil(raw) if kitchen else math.floor(raw * 100 + .5) / 100


def metrics(rows, prediction):
    errors = np.asarray([prediction(x) - y for x, y in rows])
    return {"n": len(rows), "mae": round(float(np.mean(np.abs(errors))), 3),
            "under5Pct": round(100 * float(np.mean(errors <= -5)), 2)}


def fit(rows, features, factorer, kitchen, alpha):
    baselines, factors = zip(*(factorer(x) for x, _ in rows))
    inputs = np.array([[row[k] for k in features] for row in factors])
    targets = np.array([y for _, y in rows]) - baselines
    fitted = make_pipeline(StandardScaler(), Ridge(alpha=alpha)).fit(inputs, targets)
    scaler, ridge = fitted.named_steps["standardscaler"], fitted.named_steps["ridge"]
    coef = ridge.coef_ / scaler.scale_
    artifact = {"schema": 2, "source": "synthetic",
            "target": "active_menu_minutes" if kitchen else "pickup_to_delivery_minutes",
            "features": features, "intercept": round(float(ridge.intercept_ - coef @ scaler.mean_), 12),
            "coefficients": coef.round(12).tolist()}
    digest = hashlib.sha256(json.dumps(artifact, sort_keys=True).encode()).hexdigest()
    return {**artifact, "version": "synthetic-" + digest[:12]}


def experiment(name, rounds, seed):
    kitchen = name == "kitchen"
    generator, factorer = (kitchen_row, kitchen_factors) if kitchen else (delivery_row, delivery_factors)
    sets = ([KITCHEN, KITCHEN + ["pressure_sq", "batch_load", "side_load"],
             KITCHEN + ["pressure_sq", "batch_load", "side_load", "soup_batch", "side_batch"]] if kitchen else
            [DELIVERY, DELIVERY + ["distance_traffic", "traffic_peak"],
             DELIVERY + ["distance_traffic", "traffic_peak", "distance_rain", "distance_snow", "distance_sq"]])
    offset = 100 if kitchen else 200
    training_seed = np.random.SeedSequence([offset + 1, seed])
    training = samples(generator, rounds[-1], training_seed, .26)
    validation = samples(generator, 1500, offset + 2, .43)
    candidates, round_notes, trials = [], [], []
    for n in rounds:
        results = []
        for features in sets:
            for alpha in (.1, 10.):
                model = fit(training[:n], features, factorer, kitchen, alpha)
                score = metrics(validation, lambda x: predict(model, x, factorer, kitchen))
                loss = round(score["mae"] + .035 * score["under5Pct"], 6)
                results.append((loss, n, model, alpha, score))
                trials.append({"n": n, "features": features, "alpha": alpha, "score": loss, "validation": score})
        best = min(results, key=lambda item: item[0])
        round_notes.append({"n": n, "score": best[0], "validation": best[4]})
        candidates.extend(results)
    _, n, model, alpha, score = min(candidates, key=lambda item: item[0])
    if kitchen:
        baseline = lambda x: kitchen_factors(x)[0]
    else:
        reference = json.loads((HERE / "reference_delivery.json").read_text(encoding="utf-8"))
        baseline = lambda x: predict(reference, x, factorer, kitchen)
    tests = {"normal": samples(generator, 1200, offset + 3, 0),
             "stress": samples(generator, 1200, offset + 4, 1)}
    evaluation = {group: {"baseline": metrics(rows, baseline),
                          "model": metrics(rows, lambda x: predict(model, x, factorer, kitchen))}
                  for group, rows in tests.items()}
    model["evaluation"] = {"trainN": n, "validation": score, "rounds": round_notes,
                           "alpha": alpha, "heldOut": evaluation}
    fixture = ({"menu": "tteok", "quantity": 3, "pending": 10, "staff": 2, "stations": 3} if kitchen else
               dict(zip(DELIVERY, (3.2, 2, 0, 1, 1, 0, 1))))
    model["fixture"] = {"inputs": fixture, "minutes": predict(model, fixture, factorer, kitchen)}
    return model, trials


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sizes", nargs="+", type=int, default=ROUNDS, help="candidate training row counts")
    parser.add_argument("--seed", type=int, default=0, help="training data seed; validation and test stay fixed")
    options = parser.parse_args()
    if min(options.sizes) < 100 or options.seed < 0:
        parser.error("training sizes must be at least 100 and the seed must be nonnegative")
    rounds = sorted(set(options.sizes))
    output = HERE / "output" / "prototype"
    output.mkdir(parents=True, exist_ok=True)
    for name, filename, global_name in [("kitchen", "kitchen-model.js", "KitchenArtifact"),
                                         ("delivery", "eta-model.js", "ETAArtifact")]:
        model, trials = experiment(name, rounds, options.seed)
        encoded = json.dumps(model, indent=2)
        (WEB / filename).write_text(
            f"// Generated by delivery_eta/train_prototype.py.\n((root) => {{\n  const artifact = {encoded};\n"
            f'  if (typeof module === "object") module.exports = artifact;\n  else root.{global_name} = artifact;\n'
            "})(globalThis);\n", encoding="utf-8")
        (output / f"{name}.json").write_text(json.dumps({"seed": options.seed, "model": model, "trials": trials}, indent=2) + "\n",
                                               encoding="utf-8")
        print(name, json.dumps(model["evaluation"]))


if __name__ == "__main__":
    main()
