import json
import unittest
from datetime import timedelta

from model import features,stamp
from tune import expand, independent_synthetic, prediction, run, train_candidate


class TuningTests(unittest.TestCase):
    def test_saved_model_roundtrip(self):
        rows=independent_synthetic()[:100]
        bundle=train_candidate(rows,"interaction",1)
        x=features(4,2,1,2,stamp("2026-12-04T18:00:00+09:00"))
        self.assertEqual(expand(x,"interaction")[-1],8)
        self.assertAlmostEqual(prediction(bundle,x),prediction(json.loads(json.dumps(bundle)),x))
        with self.assertRaises(ValueError):
            prediction({"schema":1},x)

    def test_test_labels_cannot_change_candidate_selection(self):
        rows=independent_synthetic()
        train,valid,check=rows[:400],rows[400:500],rows[500:600]
        a,bundle_a=run(train,valid,{"check":check},"test")
        moved=[(r[0],r[1]+timedelta(minutes=30),r[2],r[3]+30) for r in check]
        b,bundle_b=run(train,valid,{"check":moved},"test")
        self.assertEqual(bundle_a,bundle_b)
        self.assertEqual(a["chosen_using_validation_only"],b["chosen_using_validation_only"])
        self.assertNotEqual(a["held_out"], b["held_out"])
