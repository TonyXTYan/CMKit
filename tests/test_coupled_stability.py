import math
import unittest
from fractions import Fraction

from python.oscillations import coupled_stability


class CoupledStability(unittest.TestCase):
    def test_endpoints(self):
        for c in (-6.1, -6, -5.9, -3, -2.25, 0, 3.9, 4, 4.1):
            state = coupled_stability(1, 1, c, 4, 0.5, 1)
            self.assertEqual(state, (c, -6, 4, 2, -6 < c < 4))
            self.assertEqual(state, coupled_stability(4, c, 1, 1, 1, 0.5))

    def test_hurwitz_minors(self):
        for a, d, g, h in [(1, 1, 1, 1), (2, 9, 1, 7), (4, 3, 2, 3)]:
            A, B, C = 2*(g+h), a+d+4*g*h, 2*(g*d+h*a)
            # Solve Delta3 = A B C - C² - A² D = 0 for b c with exact rationals.
            bound = a*d - Fraction(A*B*C-C*C, A*A)
            for p in (bound-1, bound+1, 0, a*d, a*d+1):
                s = coupled_stability(a, 1, float(p), d, g, h)
                self.assertEqual(s.stable, bound < p < a*d)
                self.assertTrue(math.isclose(s.lower, bound, rel_tol=2e-14))

    def test_scaled_products(self):
        for a, g, expected in [(1e-150, 1e200, -4e250), (1e150, 1e-200, -4e-250)]:
            s = coupled_stability(a, 0, 0, a, g, g)
            self.assertTrue(math.isclose(s.lower, expected, rel_tol=2e-14))
        for g, units in [(2.0**-283, 1), (2.0**-282.5, 2)]:
            a = 2.0**-510
            self.assertEqual(coupled_stability(a, 1, 0, a, g, g).lower, -units*2.0**-1074)
        s = coupled_stability(2.0**150, 1, 0, 2.0**-1074, 2.0**800, 2.0**-426)
        self.assertTrue(math.isclose(s.lower, -1.25 * 2.0**-698, rel_tol=2e-14))
        s = coupled_stability(1e300, 1, -0.5, 1e-300, 1e300, 1e-300)
        self.assertTrue(math.isclose(s.omega2, 2e-300, rel_tol=2e-14))
        self.assertTrue(math.isclose(s.lower, -1, rel_tol=2e-14))

    def test_domains(self):
        for args in [(1, 1, 1, 4, 0, 1), (1, True, 1, 4, 1, 1), (1, 1, math.inf, 4, 1, 1),
                     (1, 1e-200, 1e-200, 1, 1, 1), (1, 1, 1, 1, 1e200, 1e200)]:
            with self.assertRaises(ValueError):
                coupled_stability(*args)
