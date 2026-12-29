import unittest
from math import inf, nan, pi, sqrt

from python.chain import chain_mode, chain_motion, chain_projection


class ChainTests(unittest.TestCase):
    def near(self, a, b):
        self.assertAlmostEqual(a, b, delta=1e-12)

    def test_modes(self):
        modes = [chain_mode(6, j, 2, 3) for j in range(1, 7)]
        for j, (omega, shape) in enumerate(modes):
            if j:
                self.assertGreater(omega, modes[j-1].omega)
            for k, mode in enumerate(modes):
                self.near(sum(a*b for a, b in zip(shape, mode.shape)), int(j == k))
            z = [0, *shape, 0]
            for i, a in enumerate(shape):
                self.near(3*(2*a - z[i] - z[i+2]), 2*omega**2*a)

    def test_single_mass_and_central_node(self):
        single = chain_motion([2], [3], pi/4, 1, 2)
        self.near(single.x[0], 1.5)
        self.near(single.v[0], -4)
        x, v = [1, 0, -1], [0, 0, 0]
        rows = chain_projection(x, v, 2, 1)
        self.near(rows[1].omega, 1)
        self.near(rows[1].q, sqrt(2))
        after = chain_motion(x, v, pi/2, 2, 1)
        for i in range(3):
            self.near(rows[i].energy, 2 if i == 1 else 0)
            self.near(after.x[i], 0)
            self.near(after.v[i], -x[i])

    def test_energy_and_reversibility(self):
        x, v = [0.2, -0.4, 0.1, 0.9, -0.3], [0.3, 0.4, -0.7, -0.6, 0.9]
        rows = chain_projection(x, v, 2, 3)
        z = [0, *x, 0]
        energy = sum(u*u for u in v) + 1.5*sum((a-b)**2 for a, b in zip(z, z[1:]))
        self.near(sum(row.energy for row in rows), energy)
        s = chain_motion(x, v, 1.7, 2, 3)
        back = chain_motion(s.x, s.v, -1.7, 2, 3)
        for i, mode in enumerate(chain_projection(s.x, s.v, 2, 3)):
            self.near(mode.energy, rows[i].energy)
            self.near(back.x[i], x[i])
            self.near(back.v[i], v[i])

    def test_invalid(self):
        for j in (0, 1.5, 4, True):
            self.assertRaises(ValueError, chain_mode, 3, j, 1, 1)
        self.assertRaises(ValueError, chain_mode, 10001, 1, 1, 1)
        self.assertRaises(ValueError, chain_projection, [], [], 1, 1)
        self.assertRaises(ValueError, chain_projection, [1], [0, 0], 1, 1)
        self.assertRaises(ValueError, chain_projection, [nan], [0], 1, 1)
        self.assertRaises(ValueError, chain_projection, [1e308], [0], 1, 1)
        self.assertRaises(ValueError, chain_mode, 1, 1, 0, 1)
        self.assertRaises(ValueError, chain_motion, [1], [0], 1, 1, -1)
        self.assertRaises(ValueError, chain_motion, [1], [0], inf, 1, 1)
