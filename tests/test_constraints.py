import unittest
from math import sqrt

from python.constraints import rattle, shake

M = [1, 1]
Q = [[-0.5, 0], [0.5, 0]]
V = [[0, -0.5], [0, 0.5]]
BONDS = [(0, 1, 1)]


def zero(x):
    return [[0, 0], [0, 0]]


class ConstraintTests(unittest.TestCase):
    def test_mass_weighting_and_coupled_bonds(self):
        trial = [[0], [1.3]]
        x = shake([1, 2], [[0], [1]], trial, BONDS)
        self.assertAlmostEqual(x[0][0], 0.2, delta=1e-11)
        self.assertAlmostEqual(x[1][0], 1.2, delta=1e-11)
        self.assertEqual(trial, [[0], [1.3]])
        z = shake([1, 1, 1], [[0], [1], [2]], [[0], [1], [3]], [(0, 1, 1), (1, 2, 1)])
        for i, (a,) in enumerate(z):
            self.assertAlmostEqual(a, i+1/3, delta=1e-11)

    def test_rotation_and_reversal(self):
        q, v = rattle(M, Q, V, 0.2, zero, BONDS)
        self.assertAlmostEqual(q[1][0], sqrt(0.96)/2, delta=1e-11)
        self.assertAlmostEqual(v[1][0], -0.1, delta=1e-11)
        self.assertAlmostEqual(v[1][1], sqrt(0.96)/2, delta=1e-11)
        q, v = rattle(M, q, v, -0.2, zero, BONDS)
        for row, target in zip(q+v, Q+V):
            for a, b in zip(row, target):
                self.assertAlmostEqual(a, b, delta=1e-11)

    def test_invalid(self):
        for bonds in [[(0, 0, 1)], [(0, 1, 2)], [(0, 1, 1), (1, 0, 1)]]:
            with self.assertRaises(ValueError):
                shake(M, Q, Q, bonds)
        with self.assertRaises(ValueError):
            rattle(M, Q, Q, 0.1, zero, BONDS)
        with self.assertRaises(ValueError):
            rattle(M, Q, V, 2, zero, BONDS)
