import math
import unittest

from python.oscillations import coupled_motion, pendulum_wave


class Oscillations(unittest.TestCase):
    def test_transfer(self):
        # Frequencies 1 and 2 rad/s have opposite signs of cos(ωt) at t = π.
        motion = coupled_motion([1, 1, 1.5], [1, 0, 0, 0], math.pi)
        for x, y in zip(motion.state, [0, -1, 0, 0]):
            self.assertAlmostEqual(x, y, delta=1e-12)
        self.assertAlmostEqual(motion.coupling_energy, 0.75, delta=1e-12)

    def test_energy_and_reversal(self):
        for c in [0, 1.5]:
            system = [2, 3, c]
            state = [0.3, -0.7, 1, 2]
            motion = coupled_motion(system, state, 4)
            self.assertAlmostEqual(sum(motion[1:]), 5 + 1.5*(0.09 + 0.49) + c/2, delta=1e-12)
            for x, y in zip(coupled_motion(system, motion.state, -4).state, state):
                self.assertAlmostEqual(x, y, delta=1e-12)

    def test_tuning(self):
        bobs = pendulum_wave(5, 8, 12, -math.pi/2, 9.81)
        self.assertEqual([b.cycles for b in bobs], list(range(8, 13)))
        for bob in bobs:
            self.assertAlmostEqual(bob.period*bob.cycles, 12, delta=1e-12)
            self.assertAlmostEqual(7.416298709205488*math.sqrt(bob.length/9.81), bob.period, delta=1e-10)

    def test_domains(self):
        for args in [(True, 1, 1, 1, 1), (0, 8, 1, 1, 1), (2, 2**53-1, 1, 1, 1),
                     (3, 1, 1, 0, 1), (3, 1, 1, math.pi, 1), (3, 1, math.inf, 1, 1)]:
            with self.assertRaises(ValueError):
                pendulum_wave(*args)
        for system in [[0, 1, 1], [1, -1, 1], [1, 1, -1], [1, 1, math.nan]]:
            with self.assertRaises(ValueError):
                coupled_motion(system, [0]*4, 1)
