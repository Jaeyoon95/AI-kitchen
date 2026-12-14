"""Linear regression for minutes from pickup confirmation to delivery."""
import argparse
import csv
from datetime import datetime, date, time, timedelta, timezone
import json
from math import isfinite
from pathlib import Path
import random
from statistics import median

from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error
from sklearn.model_selection import train_test_split

FEATURES = ("distance_km", "traffic_index", "rain", "stops_before_dropoff", "peak", "weekend")
RAW = ("picked_up_at", "delivered_at", *FEATURES[:4])
LOCAL = timezone(timedelta(hours=9))


def stamp(text):
    value = datetime.fromisoformat(text)
    if value.utcoffset() is None:
        raise ValueError("timestamps need timezone offsets (e.g. +09:00)")
    return value


def features(distance, traffic, rain, stops, picked_up):
    if not (isfinite(distance) and distance > 0 and traffic in (0, 1, 2)
            and rain in (0, 1) and int(stops) == stops and 0 <= stops <= 20):
        raise ValueError("distance > 0, traffic 0/1/2, rain 0/1, stops 0..20 required")
    local = picked_up.astimezone(LOCAL)
    return (distance, traffic, rain, stops, int(local.hour in (11, 12, 17, 18, 19, 20)), int(local.weekday() >= 5))


def synthetic(path):
    rng = random.Random(20261204)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(RAW)
        for i in range(30):
            day = date(2026, 9, 1) + timedelta(days=i)
            for minute in sorted(rng.sample(range(600, 1320), 50)):
                picked = datetime.combine(day, time(minute // 60, minute % 60), LOCAL)
                distance = round(rng.uniform(0.5, 8), 2)
                traffic = rng.randrange(3)
                rain = int(rng.random() < 0.25)
                stops = rng.randrange(4)
                d, t, r, s, peak, weekend = features(distance, traffic, rain, stops, picked)
                noise = rng.gauss(0, 2.1 + 0.2 * t)
                # Slight nonlinearity and day effects keep the toy problem imperfect.
                minutes = max(2, 4 + 2.5*d + 2.3*t + 2.8*r + 3.3*s + 1.9*peak + weekend + .16*d*t
                              + 0.9*((i % 5)-2)/2 + noise)
                delivered = picked + timedelta(seconds=round(minutes*60))
                writer.writerow((picked.isoformat(), delivered.isoformat(), distance, traffic, rain, stops))


def load_orders(path):
    rows = []
    with path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        if not set(RAW).issubset(reader.fieldnames or []):
            raise ValueError("required columns: " + ", ".join(RAW))
        for line, row in enumerate(reader, 2):
            try:
                # This legacy estimator has no snow feature.
                if row.get("snow") == "1":
                    continue
                picked, delivered = stamp(row["picked_up_at"]), stamp(row["delivered_at"])
                target = (delivered-picked).total_seconds()/60
                if not 0 < target <= 360:
                    raise ValueError("pickup-to-delivery must be between 0 and 360 minutes")
                x = features(float(row["distance_km"]), int(row["traffic_index"]),
                             int(row["rain"]), int(row["stops_before_dropoff"]), picked)
                rows.append((picked, delivered, x, target))
            except (ValueError, TypeError) as exc:
                raise ValueError(f"{path.name} row {line}: {exc}") from exc
    return sorted(rows)


def split_days(rows):
    days = sorted({r[0].astimezone(LOCAL).date() for r in rows})
    if len(days) < 5:
        raise ValueError("need at least 5 pickup dates for chronological train/validation/test")
    valid_day, test_day = days[int(len(days)*.6)], days[int(len(days)*.8)]
    valid_cut = datetime.combine(valid_day, time(), LOCAL)
    test_cut = datetime.combine(test_day, time(), LOCAL)
    # Do not use labels that would not yet exist when the next period starts.
    train = [r for r in rows if r[0] < valid_cut and r[1] < valid_cut]
    valid = [r for r in rows if valid_cut <= r[0] < test_cut and r[1] < test_cut]
    test = [r for r in rows if r[0] >= test_cut]
    if len(train) < 12 or not valid or not test:
        raise ValueError("too few completed orders in the chronological splits")
    return train, valid, test


def fit(rows):
    x, y = zip(*((row[2], row[3]) for row in rows))
    return LinearRegression().fit(x, y)


def report(actual, estimate):
    return {"mae_min": round(float(mean_absolute_error(actual, estimate)), 3),
            "rmse_min": round(float(mean_squared_error(actual, estimate)**.5), 3),
            "underby_5min_pct": round(100*sum(y-p >= 5 for y,p in zip(actual,estimate))/len(actual), 2)}


def score(model, train, evaluation):
    y = [r[3] for r in evaluation]
    p = model.predict([r[2] for r in evaluation]).clip(min=1)
    return {"linear": report(y, p), "constant_train_median": report(y, [median(r[3] for r in train)]*len(y))}


def train_report(path, artifact, source):
    rows = load_orders(path)
    tr, va, te = split_days(rows)
    model = fit(tr)
    details = {"data":source, "train_n":len(tr),"validation_n":len(va),"test_n":len(te),
               "rows_purged_at_boundaries":len(rows)-len(tr)-len(va)-len(te),
               "validation":score(model, tr, va), "test":score(model,tr,te),
               "same_test_learning_curve": {str(n):score(fit(tr[:n]),tr[:n],te)["linear"]["mae_min"]
                    for n in sorted({min(len(tr), n) for n in (30, 100, 300, len(tr))})}}
    artifact.parent.mkdir(parents=True, exist_ok=True)
    artifact.write_text(json.dumps({"schema":1,"source":source,"target":"pickup_to_delivery_minutes",
        "features":FEATURES, "intercept":float(model.intercept_), "coefficients":model.coef_.tolist(),
        "evaluation":details},indent=2),encoding="utf-8")
    return details


def predict(model, x):
    if model.get("schema") != 1 or tuple(model.get("features", ())) != FEATURES:
        raise ValueError("incompatible model artifact")
    coef = model["coefficients"]
    if len(coef) != len(FEATURES) or len(x) != len(FEATURES):
        raise ValueError("wrong coefficient or feature count")
    prediction = model["intercept"] + sum(c*v for c,v in zip(coef,x))
    if not isfinite(prediction):
        raise ValueError("non-finite model prediction")
    return round(max(1, prediction), 2)


def foodhub(path):
    # Separate diagnostic: NEVER feed the FoodHub labels to the full-feature model.
    rows, skipped, seen = [], 0, set()
    with path.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        if not {"order_id","day_of_the_week","delivery_time"}.issubset(reader.fieldnames or []):
            raise ValueError("expected order_id, day_of_the_week, delivery_time")
        for r in reader:
            try:
                day, target = r["day_of_the_week"].strip().lower(), float(r["delivery_time"])
                if not (r["order_id"] and r["order_id"] not in seen and day in ("weekday","weekend") and 0 < target <= 360):
                    raise ValueError("duplicate or invalid row")
                rows.append(([int(day=="weekend")], target))
                seen.add(r["order_id"])
            except (TypeError, ValueError, AttributeError):
                skipped += 1
    train, test = train_test_split(rows, test_size=.2, random_state=42)
    x, y = zip(*train)
    xt, yt = zip(*test)
    m = LinearRegression().fit(x, y)
    return {"rows":len(rows), "skipped":skipped, "train_n":len(train), "test_n":len(test),
            "split":"random; no order timestamps; different model, not external validation",
            "weekend_only":report(yt,m.predict(xt)), "constant_train_median":report(yt,[median(y)]*len(yt))}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    cmd = p.add_subparsers(dest="command", required=True)
    demo = cmd.add_parser("demo", help="generate separate synthetic train/validation/test periods")
    demo.add_argument("--out", type=Path, default=Path("delivery_eta/output"))
    train = cmd.add_parser("train", help="retrain using labeled pickup/delivery CSV")
    train.add_argument("csv", type=Path)
    train.add_argument("--model", type=Path, required=True)
    existing = cmd.add_parser("foodhub", help="local CSV diagnostic, separate weekend-only model")
    existing.add_argument("csv", type=Path)
    infer = cmd.add_parser("predict", help="predict minutes after pickup")
    infer.add_argument("model", type=Path)
    infer.add_argument("--distance-km", type=float, required=True)
    infer.add_argument("--traffic", type=int, choices=(0,1,2), required=True)
    infer.add_argument("--rain", type=int, choices=(0,1), required=True)
    infer.add_argument("--stops", type=int, required=True)
    infer.add_argument("--picked-up-at", required=True)
    a = p.parse_args()
    try:
        if a.command == "demo":
            source = a.out/"synthetic_orders.csv"
            synthetic(source)
            result = train_report(source, a.out/"synthetic_model.json", "synthetic")
        elif a.command == "train":
            result = train_report(a.csv, a.model, "user_csv")
        elif a.command == "foodhub":
            result = foodhub(a.csv)
        else:
            model = json.loads(a.model.read_text(encoding="utf-8"))
            x = features(a.distance_km, a.traffic, a.rain, a.stops, stamp(a.picked_up_at))
            minutes = predict(model,x)
            result = {"pickup_to_delivery_minutes": minutes, "source":model["source"],
                      "estimated_arrival":(stamp(a.picked_up_at)+timedelta(minutes=minutes)).isoformat(timespec="seconds")}
    except (OSError, ValueError, KeyError) as exc:
        p.error(str(exc))
    print(json.dumps(result,indent=2))


if __name__ == "__main__":
    main()
