import unittest
from math import inf

from python.nbody import nbody_totals, nbody_derivative, nbody_rk4, nbody_verlet, pair_forces

Q = [[0, 0], [2, 0], [0, 3]]
V = [[1, 2], [4, -1], [-1, 3]]


def elastic(i, j, dr, dv):
    return dr


class NBodyTests(unittest.TestCase):
    def test_pair_sums(self):
        def pair(i, j, dr, dv):
            return [a + b for a, b in zip(dr, dv)]

        # The sum at i is sum_j (q_j + v_j) − 3(q_i + v_i).
        f = pair_forces(Q, V, pair)
        self.assertEqual(f, [[3, 1], [-12, 10], [9, -11]])
        dq, dv = nbody_derivative([1, 2, 3], Q, V, 0, lambda t, q, v: f)
        self.assertEqual(dq, V)
        self.assertEqual(dv, [[3, 1], [-6, 5], [3, -11/3]])
        self.assertEqual(pair_forces(Q, None, elastic, [(1, 0), (2, 0)]), [[2, 3], [-2, 0], [0, -3]])
        self.assertEqual(pair_forces(Q, None, elastic, []), [[0, 0]]*3)

    def test_time_dependent_drag(self):
        # q=t², v=2t solve q″=2+2t−v.
        times = []

        def drag(t, q, v):
            times.append(t)
            f = [[2*(2 + 2*t - v[0][0])]]
            q[0][0] = v[0][0] = 100
            return f

        x, u = [[1]], [[2]]
        q, v = nbody_rk4([2], x, u, 1, 0.5, drag)
        self.assertEqual((x, u), ([[1]], [[2]]))
        self.assertEqual(times, [1, 1.25, 1.25, 1.5])
        self.assertAlmostEqual(q[0][0], 2.25, delta=1e-13)
        self.assertAlmostEqual(v[0][0], 3, delta=1e-13)

    def test_verlet(self):
        def spring(q):
            return [[-q[0][0]]]

        q, v = nbody_verlet([1], [[1]], [[0]], 0.1, spring)
        self.assertAlmostEqual(q[0][0], 0.995, delta=1e-13)
        self.assertAlmostEqual(v[0][0], -0.09975, delta=1e-13)
        q, v = nbody_verlet([1], q, v, -0.1, spring)
        self.assertAlmostEqual(q[0][0], 1, delta=1e-13)
        self.assertAlmostEqual(v[0][0], 0, delta=1e-13)

    def test_validation_and_zero_step(self):
        m = [1, 2, 3]
        for q, v in (nbody_verlet(m, Q, V, 0, self.fail), nbody_rk4(m, Q, V, 1, 0, self.fail)):
            self.assertEqual((q, v), (Q, V))
            self.assertIsNot(q[0], Q[0])
            self.assertIsNot(v[0], V[0])
        for edges in [[(0, 1), (1, 0)], [(1, 1)], [(0, 3)], [(-1, 0)]]:
            with self.assertRaises(ValueError):
                pair_forces(Q, V, elastic, edges)
        with self.assertRaises(ValueError):
            nbody_rk4(m, Q, V, 1e30, 1, self.fail)
        with self.assertRaises(ValueError):
            nbody_verlet([0, 1, 2], Q, V, 0, self.fail)
        with self.assertRaises(ValueError):
            nbody_derivative(m, Q, V, 0, lambda t, q, v: [[0]])
        with self.assertRaises(ValueError):
            pair_forces(Q, V, lambda *args: [inf, 0])

    def test_totals(self):
        z = nbody_totals([2, 3], [[1, 2, -1], [3, -1, 2]], [[2, -1, 3], [-1, 4, 2]])
        self.assertEqual(z.kinetic, 45.5)
        for x, expected in zip(z.centre, [2.2, 0.2, 0.8]):
            self.assertAlmostEqual(x, expected, delta=1e-13)
        self.assertEqual(z.momentum, [1, 10, 12])
        self.assertEqual(z.angular, [[0, 23, 34], [-23, 0, -20], [-34, 20, 0]])
