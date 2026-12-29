import unittest
from math import cos, dist, hypot, inf, sin

from python.rigid import boris_step, rigid_derivative, rigid_invariants, rigid_step

I = [2, 3, 4]
ZERO = [0, 0, 0]
AXIS = [0, 0, 1]


class RigidTests(unittest.TestCase):
    def test_euler_and_orientation(self):
        s = [1, 2, 3, 1, 0, 0, 0]
        self.assertEqual(rigid_derivative(s, I), [-3, 2, -0.5, 0, 0.5, 1, 1.5])
        self.assertEqual(rigid_derivative(s, I, [6, -6, 2])[:3], ZERO)
        world = rigid_invariants([1, 0, 0, 1, 0, 0, 1], I).angular_momentum
        self.assertLess(dist(world, [0, 2, 0]), 1e-12)
        self.assertAlmostEqual(rigid_step([0, 0, 0, 1, 0, 0, 0], 0.5, I, [0, 0, 8])[2], 1)

    def test_torque_free(self):
        s = [0.5, 1, -0.7, 1, 0, 0, 0]
        for _ in range(100):
            s = rigid_step(s, 0.01, I)
        result = rigid_invariants(s, I)
        self.assertAlmostEqual(result.energy, 2.73, delta=1e-10)
        self.assertLess(dist(result.angular_momentum, [1, 3, -2.8]), 3e-10)
        self.assertAlmostEqual(hypot(*s[3:]), 1, delta=1e-12)

    def test_axial_and_cyclotron_motion(self):
        def errors(n):
            s = [0, 0, 2, 1, 0, 0, 0]
            x, v = ZERO, [1, 0, 0]
            for _ in range(n):
                s = rigid_step(s, 1/n, I)
                x, v = boris_step(x, v, 1/n, 1, ZERO, AXIS)
            self.assertAlmostEqual(hypot(*v), 1, delta=1e-12)
            return dist(s[3:], [cos(1), 0, 0, sin(1)]), dist(v, [cos(1), -sin(1), 0])

        a, b = errors(10)
        c, d = errors(20)
        self.assertLess(c, 6e-8)
        self.assertLess(d, 2.1e-4)
        self.assertAlmostEqual(a/c, 16, delta=0.1)
        self.assertAlmostEqual(b/d, 4, delta=0.01)
        self.assertEqual(boris_step(ZERO, ZERO, 2, -1, AXIS, ZERO), ([0, 0, -2], [0, 0, -2]))

    def test_invalid(self):
        self.assertRaises(ValueError, rigid_step, [0]*7, 0.1, I)
        self.assertRaises(ValueError, rigid_derivative, [1]*7, [1, 1, 0])
        self.assertRaises(ValueError, rigid_invariants, [1], I)
        self.assertRaises(ValueError, boris_step, ZERO, ZERO, inf, 1, ZERO, AXIS)
        self.assertRaises(ValueError, boris_step, ZERO, ZERO, 1, 1, ZERO, [1])
