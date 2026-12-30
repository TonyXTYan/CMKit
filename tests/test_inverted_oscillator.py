import math
import unittest

from python.inverted_oscillator import inverted_oscillator


class InvertedOscillator(unittest.TestCase):
    def test_before_release(self):
        for x, v, rate, force in [(0.3, 0.6, 1, 1), (-1, -3, 1.5, 2), (0.3, -1, 2, 2)]:
            for t in [0, 0.05, 0.1]:
                s = inverted_oscillator(x, v, rate, force, t)
                offset = math.copysign(force/rate**2, x + v/rate)
                c, h = math.cosh(rate*t), math.sinh(rate*t)
                self.assertAlmostEqual(s.x, offset+(x-offset)*c+v*h/rate, delta=1e-12)
                self.assertAlmostEqual(s.v, rate*(x-offset)*h+v*c, delta=1e-12)

    def test_release_and_coast(self):
        for sign in [-1, 1]:
            t = math.log(2)/2
            s = inverted_oscillator(sign/2, 0, 2, 4, t)
            self.assertEqual(s.status, "recoverable")
            self.assertEqual(s.capture_time, t)
            self.assertEqual(s.force, 0)
            self.assertAlmostEqual(s.x, 0.375*sign, delta=1e-12)
            self.assertEqual(s.v, -2*s.x)
            later = inverted_oscillator(sign/2, 0, 2, 4, t+1)
            self.assertAlmostEqual(later.x, s.x*math.exp(-2), delta=1e-12)
        self.assertEqual(inverted_oscillator(1, -2, 2, 4, 0).force, 0)

    def test_limits(self):
        edge = inverted_oscillator(0.5, 0.5, 1, 1, 1000)
        self.assertEqual(edge.status, "boundary")
        self.assertEqual(edge.growing, 0.5)
        self.assertEqual(edge.capture_time, math.inf)
        self.assertEqual(inverted_oscillator(2, 0, 1, 1, 0).status, "escaping")
        self.assertAlmostEqual(inverted_oscillator(1e-20, 0, 1, 1, 0).capture_time,
                               1e-20, delta=1e-35)
        for args in [(2, 0, 1, 1, 1000), (1, 0, 1, 1, -1), (1, 0, 0, 1, 1),
                     (True, 0, 1, 1, 1), (math.inf, 0, 1, 1, 1)]:
            with self.assertRaises(ValueError):
                inverted_oscillator(*args)
