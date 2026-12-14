"""Choose a linear delivery ETA candidate using chronological validation only."""
import argparse
from datetime import datetime, timedelta
import json
from math import isfinite
from pathlib import Path
import random

import numpy as np
from sklearn.linear_model import LinearRegression, Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from model import FEATURES, features, load_orders, report, split_days, stamp, synthetic

VARIANTS = {
    "baseline": ("base", 0),
    "distance_traffic": ("interaction", 0),
    "distance_traffic_ridge_1": ("interaction", 1),
    "distance_traffic_ridge_10": ("interaction", 10),
    "extended": ("extended", 0),
    "extended_ridge_1": ("extended", 1),
    "extended_ridge_10": ("extended", 10),
}


def expand(x, mode):
    d, traffic, rain, _, peak, _ = x
    if mode == "base":
        return tuple(x)
    if mode == "interaction":
        return (*x, d*traffic)
    if mode == "extended":
        return (*x, d*traffic, d*d, traffic*peak, d*rain)
    raise ValueError("unknown feature mode")


def train_candidate(rows, mode, alpha):
    xs = [expand(r[2], mode) for r in rows]
    ys = [r[3] for r in rows]
    fit = make_pipeline(StandardScaler(), Ridge(alpha=alpha) if alpha else LinearRegression())
    fit.fit(xs,ys)
    scale, estimator = fit.steps[0][1], fit.steps[1][1]
    slopes = estimator.coef_ / scale.scale_
    return {"schema":2,"inputs":list(FEATURES),"mode":mode, "alpha":alpha,
            "intercept":float(estimator.intercept_-np.dot(slopes,scale.mean_)), "coefficients":slopes.tolist()}


def prediction(bundle, raw):
    if bundle.get("schema") != 2 or bundle.get("inputs") != list(FEATURES):
        raise ValueError("incompatible tuned model")
    x = expand(raw,bundle["mode"])
    if len(x) != len(bundle["coefficients"]):
        raise ValueError("wrong coefficient count")
    value = bundle["intercept"] + sum(v*c for v,c in zip(x,bundle["coefficients"]))
    if not isfinite(value):
        raise ValueError("non-finite prediction")
    return max(1.0,value)


def score(bundle,rows):
    return report([r[3] for r in rows],[prediction(bundle,r[2]) for r in rows])


def evaluation(bundle,rows):
    result={"all":score(bundle,rows)}
    for key, predicate in (
        ("rain",lambda x: x[2]==1), ("heavy_traffic",lambda x: x[1]==2),
        ("long_distance",lambda x: x[0]>=5)
    ):
        group=[r for r in rows if predicate(r[2])]
        if group:
            result[key]={"n":len(group),**score(bundle,group)}
    return result


def independent_synthetic(stress=False):
    """Independent seed and later dates; no use in fit or selection."""
    rng = random.Random(13007 if stress else 13001)
    first = stamp("2026-10-01T10:00:00+09:00")
    rows=[]
    for day in range(10):
        daily = (day%5-2)*.45
        for minute in sorted(rng.sample(range(720),80)):
            picked=first+timedelta(days=day,minutes=minute)
            d=rng.uniform(.5,9.5 if stress else 8)
            traffic=rng.choices((0,1,2),weights=(15,30,55))[0] if stress else rng.randrange(3)
            rain=int(rng.random()<(.58 if stress else .25))
            stops=rng.randrange(5 if stress else 4)
            x=features(d,traffic,rain,stops,picked)
            _,_,_,_,peak,weekend=x
            extra=(1.5*traffic*peak + .30*d*rain) if stress else 0
            noise=rng.gauss(0,2.1+.2*traffic+(.6 if stress else 0))
            y=max(2,4+2.5*d+2.3*traffic+2.8*rain+3.3*stops+1.9*peak+weekend+.16*d*traffic+daily+extra+noise)
            rows.append((picked,picked+timedelta(minutes=y),x,y))
    return rows


def run(train,valid,checks,source):
    candidates={name:train_candidate(train,*params) for name,params in VARIANTS.items()}
    validation={name:score(item,valid) for name,item in candidates.items()}
    # Prefer simpler incumbents if the MAE gap is under 0.01 minute.
    best=min(v["mae_min"] for v in validation.values())
    selected=next(name for name in VARIANTS if validation[name]["mae_min"] <= best+.01)
    old,new=candidates["baseline"],candidates[selected]
    check_results={}
    for name,rows in checks.items():
        reference=evaluation(old,rows)
        candidate=evaluation(new,rows)
        check_results[name]={"n":len(rows),"baseline":reference,"candidate":candidate,
                             "mae_gain_min":round(reference["all"]["mae_min"]-candidate["all"]["mae_min"],3)}
    return {"source":source,"train_n":len(train),"validation_n":len(valid),
            "chosen_using_validation_only":selected,"validation":validation,"held_out":check_results}, new


def main():
    p=argparse.ArgumentParser(description=__doc__)
    modes = p.add_subparsers(dest="command",required=True)
    fit=modes.add_parser("run")
    fit.add_argument("--csv",type=Path,help="real CSV in model.py schema; leave out for independent synthetic checks")
    fit.add_argument("--out",type=Path,default=Path("delivery_eta/output/tuning"))
    pred=modes.add_parser("predict")
    pred.add_argument("artifact",type=Path)
    pred.add_argument("--distance-km",type=float,required=True)
    pred.add_argument("--traffic",type=int,required=True)
    pred.add_argument("--rain",type=int,required=True)
    pred.add_argument("--stops",type=int,required=True)
    pred.add_argument("--picked-up-at",required=True)
    a=p.parse_args()
    try:
        if a.command=="run":
            a.out.mkdir(parents=True,exist_ok=True)
            file=a.csv or a.out/"training_scenario.csv"
            if a.csv is None:
                synthetic(file)
            train,valid,test=split_days(load_orders(file))
            checks={"latest_real_days":test} if a.csv else {
                "new_normal":independent_synthetic(), "new_rain_and_congestion":independent_synthetic(True)}
            source="user_csv" if a.csv else "synthetic"
            metrics,bundle=run(train,valid,checks,source)
            bundle.update(source=source, variant=metrics["chosen_using_validation_only"], target="pickup_to_delivery_minutes")
            (a.out/"candidate.json").write_text(json.dumps(bundle,indent=2),encoding="utf-8")
            (a.out/"metrics.json").write_text(json.dumps(metrics,indent=2),encoding="utf-8")
            output={k:v for k,v in metrics.items() if k!="held_out"}
            output["held_out"]={name:{"n":v["n"],"baseline":v["baseline"]["all"],"candidate":v["candidate"]["all"],
                                       "mae_gain_min":v["mae_gain_min"]} for name,v in metrics["held_out"].items()}
        else:
            bundle=json.loads(a.artifact.read_text(encoding="utf-8"))
            when=stamp(a.picked_up_at)
            minutes=prediction(bundle,features(a.distance_km,a.traffic,a.rain,a.stops,when))
            output={"source":bundle["source"],"variant":bundle["variant"],"minutes":round(minutes,2),
                    "estimated_arrival":(when+timedelta(minutes=minutes)).isoformat(timespec="seconds")}
    except (ValueError,OSError,KeyError) as error:
        p.error(str(error))
    print(json.dumps(output,indent=2))


if __name__=="__main__":
    main()
