import unittest
from math import pi, tau

from python.double_pendulum import (
    double_pendulum_derivative as derivative,
    double_pendulum_energy as energy,
    double_pendulum_sensitivity as sensitivity,
    double_pendulum_step as step,
)

P = [1, 2, 1, 0.75, 9.81]
START = [2, 1, 0.3, -0.2]
NEARBY = [2 + 1e-7, 1, 0.3, -0.2]


class DoublePendulumTest(unittest.TestCase):
    def test_right_angle(self):
        # At right angles cos(θ1−θ2) vanishes in the inertia matrix and kinetic energy.
        state = [pi / 2, 0, 2, -1]
        w1, w2, a1, a2 = derivative(state, P)
        self.assertEqual((w1, w2), (2, -1))
        self.assertAlmostEqual(a1, -9.81 - 2 * 0.75 / 3, delta=1e-13)
        self.assertAlmostEqual(a2, 4 / 0.75, delta=1e-13)
        self.assertAlmostEqual(energy(state, P), 6 + 0.75**2 + 3 * 9.81, delta=1e-13)

    def test_energy(self):
        x = START
        initial = energy(x, P)
        for _ in range(3200):
            x = step(x, 0.0025, P)
            self.assertLess(abs(energy(x, P) / initial - 1), 1e-6)

    def test_growth_and_step_halving(self):
        rate = sensitivity(START, NEARBY, 0.0025, 3200, P)
        fine = sensitivity(START, NEARBY, 0.00125, 6400, P)
        self.assertAlmostEqual(rate, fine, delta=1e-6)
        self.assertAlmostEqual(fine, 1.028111, delta=1e-6)

    def test_wrapping_and_invalid_input(self):
        x = [0, 0, 0, 0]
        a = sensitivity(x, [-0.001, 0, 0, 0], 0.01, 20, P)
        b = sensitivity(x, [tau - 0.001, 0, 0, 0], 0.01, 20, P)
        self.assertAlmostEqual(a, b, delta=1e-9)
        with self.assertRaises(ValueError):
            sensitivity(x, [tau, 0, 0, 0], 0.01, 20, P)
        with self.assertRaises(ValueError):
            sensitivity(START, NEARBY, 0.01, 0, P)
        with self.assertRaises(ValueError):
            step(START, float("nan"), P)
        with self.assertRaises(ValueError):
            derivative(START, [1, 1, 0, 1, 1])
