import unittest
from demo import scenario
from engine import Kitchen


class BaselineTests(unittest.TestCase):
    def test_busy_burner_does_not_block_packing_station(self):
        k = scenario()
        self.assertGreater(k.plan()[0]["102:0"][0], k.now)
        self.assertEqual(k.recommendations("pack")[0][0], "102:1")
        self.assertEqual(k.recommendations("pack")[0][1][0], k.now)
        self.assertTrue(all(k.tasks[key].role == "포장" for key, _ in k.recommendations("pack")))
        self.assertIn("화구 대기", k.summary("102")["reasons"])
        self.assertGreater(k.summary("102")["late"], 0)

    def test_early_completion_repredicts_but_retains_manual_eta(self):
        k = scenario()
        before = k.summary("102")["cook_eta"]
        k.orders["102"].override = k.now + 40
        k.tick(2)
        k.complete("101:0")
        self.assertLess(k.summary("102")["cook_eta"], before)
        self.assertEqual(k.summary("102")["display_ready"], k.orders["102"].override)
        self.assertEqual(k.summary("101")["actual_cook"], k.now)
        self.assertIsNone(k.summary("102")["actual_cook"])

    def test_extra_burner_only_helps_with_available_cook(self):
        k = scenario()
        original = k.summary("102")["cook_eta"]
        k.capacity["화구"] = 2
        self.assertEqual(k.summary("102")["cook_eta"], original)
        k.team["cook2"] = {"조리"}
        self.assertLess(k.summary("102")["cook_eta"], original)

    def test_assignment_and_handoff(self):
        k = Kitchen()
        k.add("1", k.now + 20, {"떡볶이": 1})
        with self.assertRaises(ValueError):
            k.start("1:0", "pack")
        with self.assertRaises(ValueError):
            k.handoff("1")
        k.start("1:0", "cook")
        k.start("1:prep", "pack")
        k.tick(8)
        k.complete("1:0")
        k.complete("1:prep")
        k.start("1:pack", "pack")
        k.tick(2)
        k.complete("1:pack")
        k.handoff("1")
        self.assertEqual(k.summary("1")["status"], "픽업 완료")

    def test_pickup_priority_vs_fifo(self):
        k = Kitchen()
        k.add("1", k.now + 30, {"떡볶이": 1})
        k.add("2", k.now + 11, {"떡볶이": 1})
        self.assertLess(k.summary("2")["late"], k.summary("2", "fifo")["late"])


if __name__ == "__main__":
    unittest.main()
