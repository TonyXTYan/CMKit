import unittest
from math import dist, hypot, inf

from python.billiards import billiard_at, billiard_sensitivity, next_collision

START = [-0.75, 0.3, 1, 0]
NEARBY = [-0.75, 0.3 + 1e-7, 1, 0]


class BilliardsTests(unittest.TestCase):
    def test_exact_trajectory(self):
        # Normal (−4/5, 3/5), then top, left and bottom walls. See symbolic/billiards.py.
        hit = next_collision(START, 0.5)
        self.assertEqual(hit["kind"], "disc")
        self.assertAlmostEqual(hit["time"], 0.35, delta=1e-13)
        self.assertLess(dist(hit["state"], [-0.4, 0.3, -0.28, 0.96]), 1e-13)
        self.assertLess(dist(billiard_at(START, 4, 0.5), [-0.578, -0.196, 0.28, 0.96]), 1e-13)

    def test_boundaries(self):
        self.assertEqual(next_collision([-1, 0.5, 1, 0], 0.5)["kind"], "x")
        self.assertEqual(next_collision([0.5, 0, 1, 0], 0.5)["time"], 0.5)
        x = [0, 0, 1, 1]
        self.assertEqual(next_collision(x, 0)["kind"], "corner")
        self.assertEqual(billiard_at(x, 1, 0), [1, 1, -1, -1])

    def test_speed_and_sensitivity(self):
        x = START
        for _ in range(1000):
            x = next_collision(x, 0.5)["state"]
            self.assertAlmostEqual(hypot(x[2], x[3]), 1, delta=2e-12)
        self.assertAlmostEqual(billiard_sensitivity(START, NEARBY, 8, 0), 0, delta=1e-13)
        self.assertAlmostEqual(billiard_sensitivity(START, NEARBY, 8, 0.5), 0.89429204, delta=1e-6)

    def test_invalid_inputs(self):
        for x in ([0, 0, 1, 0], [1, 0, 1, 0], [0.5, 0, -1, 0], [1, 0, 0, 0], [1, 0, inf, 0]):
            with self.assertRaises(ValueError):
                next_collision(x, 0.5)
        with self.assertRaises(ValueError):
            next_collision(START, 1)
        with self.assertRaises(ValueError):
            billiard_at(START, -1, 0.5)
        with self.assertRaises(ValueError):
            billiard_sensitivity(START, START, 8, 0.5)
