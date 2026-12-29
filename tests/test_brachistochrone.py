import math
import unittest
from math import pi, sqrt

from python.brachistochrone import brachistochrone_race as race


class RaceTests(unittest.TestCase):
    def near(self, x, y):
        self.assertAlmostEqual(x, y, delta=1e-13*abs(y))

    def test_unit_cycloid_and_chord(self):
        r = race(pi, 2, 1, pi/2)
        self.near(r.cycloid_time, pi)
        self.near(r.straight_time, sqrt(pi**2 + 4))
        self.near(r.cycloid[0], pi/2 - 1)
        self.near(r.cycloid[1], 1)
        fraction = pi**2/(4*(pi**2 + 4))
        self.near(r.straight[0], pi*fraction)
        self.near(r.straight[1], 2*fraction)

    def test_rising_finish(self):
        x = 3*pi/2 + 1
        r = race(x, 1, 1, pi)
        self.near(r.cycloid_time, 3*pi/2)
        self.near(r.cycloid[0], pi)
        self.near(r.cycloid[1], 2)
        first = race(x, 1, 1, 5)
        self.assertEqual(first.cycloid, (x, 1))
        self.assertLess(first.straight[0], x)
        self.assertEqual(race(x, 1, 1, 10).straight, (x, 1))

    def test_extreme_slopes(self):
        v = race(0, 4, 2, 1)
        self.near(v.cycloid_time, 2)
        self.near(v.cycloid[1], 1)
        self.assertEqual(v.straight, v.cycloid)
        steep = race(1e-12, 1, 2, 0.5)
        self.near(steep.cycloid[0], 1e-12/8)
        self.near(steep.cycloid[1], 0.25)
        shallow = race(1, 1e-20, 1, sqrt(pi/2))
        self.near(shallow.cycloid_time, sqrt(2*pi) - sqrt(2)*1e-10)
        self.near(shallow.cycloid[0], 0.5)
        self.near(shallow.cycloid[1], 1/pi)

    def test_invalid(self):
        for args in [(-1, 1, 1, 0), (1, 0, 1, 0), (1, 1, 0, 0), (1, 1, 1, -1),
                     (math.nan, 1, 1, 0), (1, math.inf, 1, 0), (1, 1, True, 0), (1e300, 1e-100, 1, 1)]:
            self.assertRaises(ValueError, race, *args)
