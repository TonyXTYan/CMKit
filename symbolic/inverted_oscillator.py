"""Check the two mode updates against the differential equation and release."""
from sympy import diff, exp, log, simplify, symbols

rate, b, t, gap = symbols('rate b t gap', positive=True)
d0 = symbols('d0', real=True)
# Positive launch with 0 < gap = B - G0 <= B. Reflection covers negative G0.
g = b - gap*exp(rate*t)
d = b + (d0-b)*exp(-rate*t)
x, v = g+d, rate*(g-d)
assert simplify(diff(x,t)-v) == 0
assert simplify(diff(v,t)-rate**2*x + 2*rate**2*b) == 0
stop = log(b/gap)/rate
assert simplify(g.subs(t,stop)) == 0
assert simplify((v+rate*x).subs(t,stop)) == 0
coast = d.subs(t,stop)*exp(-rate*(t-stop))
assert simplify((coast-x).subs(t,stop)) == 0
assert simplify((diff(coast,t)-v).subs(t,stop)) == 0
assert simplify(diff(coast,t,2)-rate**2*coast) == 0
print("Forced motion, continuous release and coasting checked")
