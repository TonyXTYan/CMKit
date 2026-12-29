import math
import unittest

from python.forces import gravity, coulomb, spring, lennard_jones, morse, uniform_force, drag, lorentz
from python.nbody import pair_forces, nbody_rk4


class Forces(unittest.TestCase):
    def test_pair_gradient(self):
        x, h = [1.2, -0.6, 0.7, 0.1], 1e-5
        for law in (lambda d: gravity(d, 2, 0.7, 2.1), lambda d: gravity(d, 2, 0.7, 2.1, 0.4),
                    lambda d: coulomb(d, 1, 3, -0.5), lambda d: spring(d, 2, 0.9, 0.5),
                    lambda d: lennard_jones(d, 1.5, 1.1), lambda d: morse(d, 2, 0.8, 1.6)):
            for i, value in enumerate(law(x).force):
                def energy(delta):
                    return law([u+delta if k == i else u for k, u in enumerate(x)]).energy
                self.assertAlmostEqual(value, (energy(h)-energy(-h))/(2*h), delta=2e-9)

    def test_examples(self):
        self.assertEqual(gravity([0], 1, 2, 3, 0.5), ([0], -12))
        self.assertEqual(coulomb([2], 3, 2, 1).force, [-1.5])
        self.assertEqual(morse([2], 3, 4, 2).energy, -3)
        self.assertEqual(lennard_jones([2], 3, 2).force, [-36])
        self.assertEqual(drag([3, 4], 2, 1), [-21, -28])
        self.assertEqual(uniform_force(2, [-3, 1]), [-6, 2])
        self.assertEqual(lorentz([1, 0, 0], -2, [1, 0, 0], [0, 0, 3]), [-2, 6, 0])

    def test_pair_damping(self):
        # Equal unit masses. The velocity difference obeys w' = -2 w.
        def damping(t, q, v):
            return pair_forces(q, v, lambda i, j, dr, dv: drag([-z for z in dv], 1))

        q, v = [[0], [1]], [[-1], [1]]
        for i in range(100):
            q, v = nbody_rk4([1, 1], q, v, i/100, 0.01, damping)
        self.assertAlmostEqual(v[1][0], math.exp(-2), delta=1e-9)
        self.assertAlmostEqual(v[1][0] + v[0][0], 0, delta=1e-13)

    def test_invalid(self):
        for law, args in [(gravity, ([0], 1, 1, 1)), (gravity, ([], 1, 1, 1, 1)),
                          (spring, ([0], 1, 1)), (coulomb, ([1], 1, math.inf, 2)),
                          (drag, ([1], 0, -1)), (lorentz, ([1], 1, [0], [0]))]:
            with self.assertRaises(ValueError):
                law(*args)
