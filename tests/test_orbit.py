from math import hypot, inf, nan, pi, sqrt
import unittest

from python.orbit import circular_speed, escape_speed, orbit_invariants, orbit_step


class OrbitTests(unittest.TestCase):
    def test_conics(self):
        self.assertAlmostEqual(circular_speed(2, 8), 2, delta=1e-14)
        self.assertAlmostEqual(escape_speed(2, 8), sqrt(8), delta=1e-14)
        circle = orbit_invariants([0, 2, 2, 0], 8)
        self.assertEqual(circle.kind, "circular")
        self.assertAlmostEqual(circle.energy, -2, delta=1e-14)
        self.assertAlmostEqual(circle.angular_momentum, -4, delta=1e-14)
        self.assertAlmostEqual(circle.eccentricity, 0, delta=1e-14)
        for v, kind in [(0, "radial"), (1, "elliptic"), (sqrt(8), "parabolic"), (3, "hyperbolic")]:
            self.assertEqual(orbit_invariants([2, 0, 0, v], 8).kind, kind)

    def test_quarter_circle_convergence(self):
        def error(n):
            s = [1, 0, 0, 1]
            for _ in range(n):
                s = orbit_step(s, pi / (2 * n), 1)
            return hypot(s[0], s[1] - 1)

        fine = error(64)
        self.assertLess(fine, 2e-4)
        self.assertAlmostEqual(error(32) / fine, 4, delta=0.05)

    def test_scaling(self):
        base = orbit_step([1, 0, 0, 0.8], 0.1, 1)
        doubled = orbit_step([2, 0, 0, 1.6], 0.1, 8)
        for x, y in zip(base, doubled):
            self.assertAlmostEqual(2 * x, y, delta=1e-14)

    def test_ellipse(self):
        s = [1, 0, 0, 0.8]
        self.assertAlmostEqual(orbit_invariants(s, 1).eccentricity, 0.36, delta=1e-14)
        for _ in range(2000):
            s = orbit_step(s, 0.005, 1)
            orbit = orbit_invariants(s, 1)
            self.assertAlmostEqual(orbit.angular_momentum, 0.8, delta=1e-12)
            self.assertAlmostEqual(orbit.energy, -0.68, delta=4e-5)

    def test_invalid(self):
        for s in [[1, 0, 0], [0, 0, 1, 0], [1, 0, nan, 0]]:
            self.assertRaises(ValueError, orbit_invariants, s, 1)
            self.assertRaises(ValueError, orbit_step, s, 1, 1)
        self.assertRaises(ValueError, orbit_step, [1, 0, -0.5, 0], 1, 1)
        self.assertRaises(ValueError, orbit_step, [1, 0, 0, 0], 2, 1)
        self.assertRaises(ValueError, orbit_step, [1, 0, 0, 1], inf, 1)
        self.assertRaises(ValueError, circular_speed, -1, 1)
        self.assertRaises(ValueError, escape_speed, 1, 0)
