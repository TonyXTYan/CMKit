import unittest
from itertools import combinations
from math import cos, dist, sin

from python.forces import gravity
from python.nbody import pair_forces
from python.spatial import barnes_hut_forces, cutoff_pairs, gravity_hermite_step


class SpatialTests(unittest.TestCase):
    def test_tree(self):
        m, q = [1,2,3,4], [[0,0],[1,0],[10,0],[11,0]]
        reference = pair_forces(q, None, lambda i,j,dr,dv: gravity(dr, 1, m[i], m[j], 1).force)
        self.assertEqual(barnes_hut_forces(m, q, 1, 1, 0), reference)
        for x, y in zip(barnes_hut_forces(m, q, 1, 1, 0.01), reference):
            self.assertLess(dist(x, y), 1e-13)
        # Wide angle still excludes self, then combines the two distant sources.
        self.assertAlmostEqual(barnes_hut_forces(m,q,1,0,100)[0][0], 2+7/(74/7)**2, delta=1e-13)
        self.assertEqual(barnes_hut_forces([1], [[2,3,4]], 1), [[0,0,0]])
        self.assertEqual(barnes_hut_forces([1,1], [[0],[0]], 1, 1), [[0],[0]])

    def test_grid(self):
        for d in (1, 2, 3):
            q = [[i%13-6, i*3%9-4, i%2][:d] for i in range(40)]
            direct = [(i,j) for i,j in combinations(range(len(q)),2) if dist(q[i],q[j]) <= 1]
            self.assertEqual(cutoff_pairs(q,1), direct)

    def test_circular_orbits(self):
        def error(n, eps):
            w = (1+eps**2)**(-0.75)
            q, v = [[0.5,0],[-0.5,0]], [[0,w/2],[0,-w/2]]
            for _ in range(n):
                q, v = gravity_hermite_step([0.5,0.5], q, v, 1/n, 1, eps)
            return dist(q[0], [cos(w)/2, sin(w)/2])

        for eps in (0, 0.5):
            fine = error(40, eps)
            self.assertLess(fine, 1.5e-9)
            self.assertAlmostEqual(error(20, eps)/fine, 16, delta=1)

    def test_invalid(self):
        self.assertRaises(ValueError, cutoff_pairs, [[1]], 0)
        self.assertRaises(ValueError, barnes_hut_forces, [1], [[0],[1]], 1)
        self.assertRaises(ValueError, barnes_hut_forces, [1,1], [[0],[0]], 1)
        self.assertRaises(ValueError, barnes_hut_forces, [1], [[0]], 1, 0, -1)
        self.assertRaises(ValueError, gravity_hermite_step, [1,1], [[0],[0]], [[0],[0]], 0.1, 1)
