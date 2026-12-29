import unittest
from math import atan, cosh, log, nextafter, pi, sinh

from python.pendulum import (
    analytical_period, numerical_period, pendulum_acceleration, pendulum_step,
    small_angle_period, specific_energy,
)


class PendulumTests(unittest.TestCase):
    def test_dynamics(self):
        self.assertEqual(pendulum_acceleration(pi / 2, 2, 3), -1.5)
        self.assertAlmostEqual(specific_energy([pi / 2, -4], 2, 3), 38, delta=1e-13)
        # For g/L = 4 the exact separatrix is θ(t) = 2 atan(sinh(2t)).
        x = [0, 4]
        for _ in range(50):
            x = pendulum_step(x, 0.01, 2, 8)
        self.assertAlmostEqual(x[0], 2 * atan(sinh(1)), delta=3e-9)
        self.assertAlmostEqual(x[1], 4 / cosh(1), delta=3e-9)
        self.assertAlmostEqual(specific_energy(x, 2, 8), 32, delta=1e-7)

    def test_periods(self):
        self.assertAlmostEqual(small_angle_period(2, 8), pi)
        self.assertEqual(numerical_period(0, 2, 8), small_angle_period(2, 8))
        # Independent quadratures from tests/compare-periods.mjs.
        for a, reference in [(-pi / 2, 7.4162987092054875), (179*pi/180, 24.51111529810688),
                             (nextafter(pi, 0), 148.7456040482612)]:
            self.assertLess(abs(numerical_period(a, 1, 1) / reference - 1), 2e-11)
        error = lambda n: abs(numerical_period(pi / 2, 1, 1, n) - 7.4162987092054875)
        self.assertAlmostEqual(error(64) / error(128), 16, delta=1)

    def test_complementary_modulus(self):
        # K ~ log(4/k′) near the upright, with error O(k′² log(4/k′)).
        t = analytical_period(nextafter(pi, 0), 1, 1, lambda k: log(4/k))
        self.assertAlmostEqual(t, 148.7456040482612, delta=1e-12)

    def test_invalid_inputs(self):
        for a in (pi, -pi, float("nan")):
            with self.assertRaises(ValueError):
                numerical_period(a, 1, 1)
        for n in (15, 16.5, 2**20 + 1):
            with self.assertRaises(ValueError):
                numerical_period(1, 1, 1, n)
        with self.assertRaises(ValueError):
            analytical_period(0, 1, 1, lambda k: 0)
        with self.assertRaises(ValueError):
            pendulum_step([0, 0], 0.1, 0, 1)
        with self.assertRaises(ValueError):
            specific_energy([0, 1e300], 1, 1)
