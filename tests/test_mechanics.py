import unittest
from math import cos, sin

from python.mechanics import euler_lagrange, hamiltonian_field, legendre_transform, variational_step


def driven(t, q, v):
    return ((1+t)*v[0]**2 - 3*q[0]**2)/2


def oscillator(t, q, v):
    return (v[0]**2 - q[0]**2)/2


class MechanicsTests(unittest.TestCase):
    def test_time_and_force(self):
        z = euler_lagrange(driven, 1, [2], [3], [1])
        self.assertAlmostEqual(z.mass[0][0], 2, delta=1e-8)
        self.assertAlmostEqual(z.rhs[0], -8, delta=1e-8)
        self.assertAlmostEqual(z.acceleration[0], -4, delta=1e-8)
        v, energy = legendre_transform(driven, 1, [2], [6], [1])
        self.assertAlmostEqual(v[0], 3, delta=1e-8)
        self.assertAlmostEqual(energy, 15, delta=1e-8)
        dq, dp = hamiltonian_field(lambda t,q,p: p[0]**2/(2*(1+t))+1.5*q[0]**2, 1, [2], [6])
        self.assertAlmostEqual(dq[0], 3, delta=1e-8)
        self.assertAlmostEqual(dp[0], -6, delta=1e-8)

    def test_time_derivative_long_after_the_start(self):
        for t in (0, 100, 1000, -1000):
            z = euler_lagrange(lambda t, q, v: (1 + 0.2*sin(t))*v[0]**2/2, t, [0], [1])
            self.assertAlmostEqual(z.acceleration[0], -0.2*cos(t)/(1 + 0.2*sin(t)), delta=1e-8)

    def test_coupling_and_nonlinear_momentum(self):
        def L(t, q, v):
            return (v[0]**2 + v[1]**2)/2 + q[0]*v[1]

        a = euler_lagrange(L, 0, [1, 2], [3, 4]).acceleration
        self.assertAlmostEqual(a[0], 4, delta=1e-8)
        self.assertAlmostEqual(a[1], -3, delta=1e-8)
        x, y = variational_step(L, 0, [0, 0], [1, 0], 0.2, [1, 0])
        self.assertAlmostEqual(x[1], -2/101, delta=1e-8)
        self.assertAlmostEqual(y[1], 0, delta=1e-8)
        v, _ = legendre_transform(lambda t,q,v: v[0]**4/4, 0, [0], [8], [1])
        self.assertAlmostEqual(v[0], 2, delta=1e-8)

    def test_midpoint_reversal(self):
        x, y = variational_step(oscillator, 0, [1], [0], 0.2, [0])
        self.assertAlmostEqual(x[0], 99/101, delta=1e-8)
        self.assertAlmostEqual(y[0], -20/101, delta=1e-8)
        q, p = variational_step(oscillator, 0.2, x, y, -0.2, y)
        self.assertAlmostEqual(q[0], 1, delta=1e-8)
        self.assertAlmostEqual(p[0], 0, delta=1e-8)

    def test_invalid(self):
        def flat(t, q, v):
            return v[0]

        with self.assertRaises(ValueError):
            euler_lagrange(flat, 0, [0], [0])
        with self.assertRaises(ValueError):
            legendre_transform(flat, 0, [0], [1], [0])
        with self.assertRaises(ValueError):
            variational_step(oscillator, 1e30, [0], [0], 1, [0])
        with self.assertRaises(ValueError):
            hamiltonian_field(lambda *args: float("nan"), 0, [0], [0])
