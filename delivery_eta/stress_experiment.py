"""Second tuning round: improve coverage of rare hard conditions, not just model complexity."""
import argparse
from datetime import timedelta
import json
from pathlib import Path
import random

from model import features, load_orders, split_days, stamp, synthetic
from tune import VARIANTS, evaluation, score, train_candidate


def scenario(seed, start, n, hard):
    rng = random.Random(seed)
    first = stamp(start)
    rows = []
    for i in range(n):
        pickup = first + timedelta(minutes=i*15)
        d = rng.uniform(.65, 10 if hard else 8)
        t = rng.choices((0,1,2), weights=(1,3,8) if hard else (4,4,4))[0]
        r = int(rng.random() < (.66 if hard else .24))
        s = rng.randrange(5 if hard else 4)
        x = features(d,t,r,s,pickup)
        _,_,_,_,peak,wk=x
        # Regime shift: extra delays in heavy traffic, especially on long rainy routes.
        penalty=(rng.uniform(.65,1.5)*t*peak + rng.uniform(.22,.48)*d*r + (t==2)) if hard else 0
        delay=max(2,4+2.5*d+2.3*t+2.8*r+3.3*s+1.9*peak+wk+.16*d*t+penalty
                  +rng.gauss(0,2.1+.2*t+(.4 if hard else 0)))
        rows.append((pickup,pickup+timedelta(minutes=delay),x,delay))
    return rows


def run(out):
    out.mkdir(parents=True,exist_ok=True)
    examples=out/"initial_training.csv"
    synthetic(examples)
    source_train,_unused_validation,_unused_test=split_days(load_orders(examples))
    # Additional TRAINING only: a balanced mixture of normal and stressful fictional jobs.
    train=source_train+scenario(621,'2026-08-01T10:00:00+09:00',450,False)+scenario(622,'2026-08-10T10:00:00+09:00',450,True)
    vn=scenario(631,'2026-10-10T10:00:00+09:00',400,False)
    vh=scenario(632,'2026-10-10T10:00:00+09:00',400,True)
    baseline=train_candidate(source_train,"base",0)
    models={"original":baseline}
    models.update({name+"_broader_training":train_candidate(train,*params) for name,params in VARIANTS.items()})
    val={key:{"normal": score(value,vn),"stress": score(value,vh)} for key,value in models.items()}
    limit=val["original"]["normal"]["mae_min"]+.10
    eligible=[k for k in models if val[k]["normal"]["mae_min"]<=limit]
    chosen=min(eligible,key=lambda k:val[k]["stress"]["mae_min"]+val[k]["normal"]["mae_min"])
    winner=models[chosen]
    holdouts={}
    for name, hard, seed in (("normal",False,641),("stress",True,642)):
        rows=scenario(seed,'2026-11-10T10:00:00+09:00',800,hard)
        holdouts[name]={"n":len(rows),"baseline":evaluation(baseline,rows),"candidate":evaluation(winner,rows)}
    show={"chosen_using_validation_only":chosen,"original_train_n":len(source_train),"broader_train_n":len(train),
          "validation":val,"new_holdouts":holdouts}
    (out/"metrics.json").write_text(json.dumps(show,indent=2),encoding="utf-8")
    (out/"candidate.json").write_text(json.dumps({**winner,"source":"synthetic_stress_experiment",
        "variant":chosen,"target":"pickup_to_delivery_minutes"},indent=2),encoding="utf-8")
    return {"selected":chosen,"eligible":eligible,"normal_validation_limit":round(limit,3),
            "test":{name:{"n":v["n"],"baseline":v["baseline"]["all"],"candidate":v["candidate"]["all"]}
                    for name,v in holdouts.items()}}


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path,default=Path("delivery_eta/output/stress_experiment"))
    print(json.dumps(run(parser.parse_args().out),indent=2))
