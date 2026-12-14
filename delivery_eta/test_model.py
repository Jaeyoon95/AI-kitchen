import csv
import tempfile
import unittest
from pathlib import Path

from model import (RAW, features, foodhub, load_orders, predict, split_days,
                   stamp, synthetic, train_report)


class DeliveryModelTests(unittest.TestCase):
    def test_end_to_end_and_separate_dates(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"data.csv"
            synthetic(path)
            train, valid, test = split_days(load_orders(path))
            self.assertEqual((len(train),len(valid),len(test)),(900,300,300))
            self.assertLess(max(r[1] for r in train), min(r[0] for r in valid))
            self.assertLess(max(r[1] for r in valid), min(r[0] for r in test))
            out = Path(tmp)/"model.json"
            metrics = train_report(path,out,"synthetic")
            self.assertLess(metrics["test"]["linear"]["mae_min"],
                            metrics["test"]["constant_train_median"]["mae_min"])
            import json
            saved = json.loads(out.read_text())
            picked = stamp("2026-09-05T18:00:00+09:00")
            a = predict(saved, features(2,1,0,0,picked))
            b = predict(saved, features(6,1,0,0,picked))
            self.assertGreater(b,a)

    def test_rejects_invalid_inputs(self):
        with self.assertRaises(ValueError):
            stamp("2026-11-22T18:00:00")
        with self.assertRaises(ValueError):
            features(-1,0,0,0,stamp("2026-11-22T18:00:00+09:00"))
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"data.csv"
            with path.open("w", newline="") as f:
                writer=csv.writer(f)
                writer.writerow(RAW)
                writer.writerow(("2026-09-01T20:00:00+09:00","2026-09-01T19:00:00+09:00",2,1,0,0))
            with self.assertRaisesRegex(ValueError,"row 2"):
                load_orders(path)

    def test_local_csv_diagnostic(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"data.csv"
            with path.open("w",newline="") as f:
                w=csv.writer(f)
                w.writerow(("order_id","day_of_the_week","delivery_time","rating"))
                for i in range(50):
                    w.writerow((i,"Weekend" if i%2 else "Weekday",15 if i%2 else 25,5))
            results=foodhub(path)
            self.assertEqual(results["test_n"],10)
            self.assertEqual(results["weekend_only"]["mae_min"],0)


if __name__=="__main__":
    unittest.main()
