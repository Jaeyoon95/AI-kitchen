"""Train the cooking-completion model on simulated peaks and write web/dist/kitchen-ml-model.js.

The target is how many minutes after an order is accepted all of its food (burner menus and
microwave sides) is done. The first input is the app's own plan for that order (`sched`); the
model corrects it with what the plan does not see, such as how many burners each cook looks after.
The app never promises less than its plan: it uses max(plan, model), so the model only adds
time where the plan is too optimistic (see predict() in web/dist/kitchen-ml.js).
Only linear models are candidates, so the browser can run them from a list of coefficients.
A gradient-boosting model is fitted as a reference and recorded, never exported.

Usage (from the repository root):
    node kitchen_ml/simulate.cjs
    python -X utf8 -B kitchen_ml/train.py
"""
import hashlib
import json
import math
from pathlib import Path

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

HERE = Path(__file__).resolve().parent
WEB = HERE.parent / "web" / "dist"
OUT = HERE / "output"
INPUTS = ["sched", "tteok", "soup", "side", "queueBurner", "activeBurner", "queueWave",
          "burners", "waves", "cooks", "packers", "recent10"]
DERIVED = ["burnersPerCook", "over", "schedOver", "queuePerBurner", "queueOver", "activePerCook", "sched2"]
SETS = {"basic": INPUTS + ["burnersPerCook"], "interactions": INPUTS + DERIVED}
RANGES = {"burners": [1, 6], "waves": [1, 3], "cooks": [1, 4], "packers": [1, 3]}


def derive(x):
    """Same as derive() in web/dist/kitchen-ml.js."""
    per_cook = x["burners"] / x["cooks"]
    over = max(0.0, per_cook - 2)
    return {**x, "burnersPerCook": per_cook, "over": over, "schedOver": x["sched"] * over,
            "queuePerBurner": x["queueBurner"] / x["burners"], "queueOver": x["queueBurner"] * over,
            "activePerCook": x["activeBurner"] / x["cooks"], "sched2": x["sched"] ** 2 / 100}


def matrix(rows, features):
    return np.array([[derive(r)[f] for f in features] for r in rows], float)


def linear(rows, features, alpha):
    fitted = make_pipeline(StandardScaler(), Ridge(alpha=alpha)).fit(matrix(rows, features), [r["actual"] for r in rows])
    scaler, ridge = fitted.named_steps["standardscaler"], fitted.named_steps["ridge"]
    coef = ridge.coef_ / scaler.scale_
    return {"features": features, "intercept": float(ridge.intercept_ - coef @ scaler.mean_), "coefficients": coef.tolist()}


def predict(model, x):
    """Same rounding as the app: whole minutes, rounded up."""
    f = derive(x)
    raw = model["intercept"] + sum(c * f[k] for k, c in zip(model["features"], model["coefficients"]))
    return max(1, math.ceil(raw))


def applied(model, x):
    """What the app uses: the model may only add time to the plan."""
    return max(x["sched"], predict(model, x))


def metrics(pred, actual):
    e = np.asarray(pred, float) - np.asarray(actual, float)
    return {"n": int(len(e)), "mae": round(float(np.mean(np.abs(e))), 2),
            "late5Pct": round(float(np.mean(e <= -5)) * 100, 1)}  # food ready 5+ min after the prediction


def main():
    rows = [json.loads(line) for line in (OUT / "orders.jsonl").read_text(encoding="utf-8").splitlines()]
    sessions = max(r["session"] for r in rows) + 1
    cut1, cut2 = round(sessions * .7), round(sessions * .85)
    train = [r for r in rows if r["session"] < cut1]
    val = [r for r in rows if cut1 <= r["session"] < cut2]
    test = [r for r in rows if r["session"] >= cut2]
    actual = lambda part: [r["actual"] for r in part]
    loss = lambda m: m["mae"] + .035 * m["late5Pct"]

    trials = []
    for name, features in SETS.items():
        for alpha in (.1, 1., 10.):
            model = linear(train, features, alpha)
            score = metrics([predict(model, r) for r in val], actual(val))
            trials.append({"set": name, "alpha": alpha, "validation": score, "loss": round(loss(score), 4), "model": model})
    best = min(trials, key=lambda t: t["loss"])
    model = best["model"]
    boost = HistGradientBoostingRegressor(max_iter=300, learning_rate=.06, max_leaf_nodes=24, random_state=0)
    boost.fit(matrix(train, SETS["basic"]), actual(train))
    boost_val = metrics(np.ceil(boost.predict(matrix(val, SETS["basic"]))), actual(val))

    busy = [r for r in test if r["burners"] / r["cooks"] >= 3]
    calm = [r for r in test if r["burners"] / r["cooks"] < 3]
    compare = {name: {"plan": metrics([r["sched"] for r in part], actual(part)),
                      "model": metrics([predict(model, r) for r in part], actual(part)),
                      "applied": metrics([applied(model, r) for r in part], actual(part)),
                      "menuOnly": metrics([r["basic"] for r in part], actual(part))}
               for name, part in (("all", test), ("calm", calm), ("busy", busy))}

    # Learning curve: the chosen setup trained on more and more simulated peaks.
    curve = []
    for k in (10, 20, 40, 80, 160, cut1):
        part = [r for r in train if r["session"] < k]
        m = linear(part, best["model"]["features"], best["alpha"])
        curve.append({"sessions": k, "orders": len(part), "mae": metrics([predict(m, r) for r in val], actual(val))["mae"]})

    # Importance: shuffle one input on the test peaks and see how much the error grows.
    rng = np.random.default_rng(0)
    base = compare["all"]["model"]["mae"]
    importance = []
    for key in INPUTS:
        grow = []
        for _ in range(5):
            values = rng.permutation([r[key] for r in test])
            shuffled = [{**r, key: v} for r, v in zip(test, values)]
            grow.append(metrics([predict(model, r) for r in shuffled], actual(test))["mae"] - base)
        importance.append({"input": key, "minutes": round(float(np.mean(grow)), 2)})
    importance.sort(key=lambda d: -d["minutes"])

    bins = list(range(-6, 7))
    hist = lambda pred: [round(float(np.mean(np.clip(np.asarray(pred) - actual(test), -6, 6) == b)) * 100, 1) for b in bins]
    describe = {k: [min(r[k] for r in rows), float(np.median([r[k] for r in rows])), max(r[k] for r in rows)] for k in INPUTS + ["actual"]}

    fixture_row = next(r for r in test if r["burners"] / r["cooks"] >= 3 and r["queueBurner"] >= 3)
    fixture = {"inputs": {k: fixture_row[k] for k in INPUTS}, "minutes": predict(model, fixture_row)}
    artifact = {"schema": 1, "source": "synthetic",
                "target": "accept_to_food_ready_minutes",
                "inputs": INPUTS, "features": model["features"],
                "intercept": round(model["intercept"], 9), "coefficients": [round(c, 9) for c in model["coefficients"]],
                "ranges": RANGES}
    artifact["version"] = "sim-" + hashlib.sha256(json.dumps(artifact, sort_keys=True).encode()).hexdigest()[:12]
    artifact["evaluation"] = {"orders": len(rows), "sessions": sessions,
                              "split": {"train": len(train), "validation": len(val), "test": len(test)},
                              "chosen": {"set": best["set"], "alpha": best["alpha"], "validation": best["validation"]},
                              "boostingReference": {"validation": boost_val}, "test": compare}
    # The fixture is computed with the rounded coefficients the browser reads.
    artifact["fixture"] = {"inputs": fixture["inputs"], "minutes": predict(artifact, fixture_row)}
    encoded = json.dumps(artifact, ensure_ascii=False, indent=2)
    (WEB / "kitchen-ml-model.js").write_text(
        "// Generated by kitchen_ml/train.py from simulated peaks. Do not edit by hand.\n((root) => {\n"
        f"  const artifact = {encoded};\n"
        '  if (typeof module === "object") module.exports = artifact;\n  else root.KitchenMLArtifact = artifact;\n'
        "})(globalThis);\n", encoding="utf-8")
    report = {"artifact": artifact["version"], "evaluation": artifact["evaluation"], "curve": curve,
              "planValidationMae": metrics([r["sched"] for r in val], actual(val))["mae"],
              "importance": importance, "hist": {"bins": bins, "plan": hist([r["sched"] for r in test]),
                                                 "model": hist([predict(model, r) for r in test]),
                                                 "applied": hist([applied(model, r) for r in test])},
              "describe": describe,
              "trials": [{k: v for k, v in t.items() if k != "model"} for t in trials]}
    (OUT / "result.json").write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("artifact", "evaluation", "curve", "planValidationMae", "importance")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
