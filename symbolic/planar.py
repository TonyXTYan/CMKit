"""The answers of the mechanics sandbox, each worked out again from its equation of motion or balance."""
from sympy import (Eq, Function, Matrix, Rational, acosh, asin, atan, cos, cosh, diff, dsolve, elliptic_k, integrate, limit, log, oo, pi, series,
                   simplify, sin, solve, sqrt, symbols, tan, tanh, trigsimp)

g, m, M, L, R, r, k, t, x, h, v = symbols('g m M L R r k t x h v', positive=True)
same = lambda a, b=0: simplify(trigsimp(a - b)) == 0


def pendulums_and_springs():
    # Gauss: K(m) = pi/2 / agm(1, sqrt(1 - m)), with the wide pendulum's T = 4 sqrt(L/g) K(sin²(θ₀/2)).
    from mpmath import agm, ellipk, mpf
    for start in (mpf('0.3'), mpf('1.5'), mpf('3')):
        from mpmath import cos as c, sin as s, pi as p
        assert abs(4*ellipk(s(start/2)**2) - 2*p/agm(1, c(start/2))) < 1e-12
    assert integrate(m/L*x**2, (x, 0, L)) == m*L**2/3
    assert same((m*L**2/3)/(m*L/2), 2*L/3)
    y = Function('y')
    bounce = lambda T: diff(cos(sqrt(k/m)*T), T, 2) + k/m*cos(sqrt(k/m)*T)
    assert same(bounce(t))


def pulleys_and_gears():
    a, S1, S2, W, mu = symbols('a S1 S2 W mu', positive=True)
    # Two weights and the rim of a wheel with I = W r²/2.
    out = solve([Eq(M*g - S1, M*a), Eq(S2 - m*g, m*a), Eq((S1 - S2)*r, W*r**2/2*a/r)], [a, S1, S2], dict=True)[0]
    assert same(out[a], (M-m)*g/(M+m+W/2))
    T = symbols('T', positive=True)
    assert solve([Eq(2*T, (M+mu)*g), Eq(T, m*g)], [m, T], dict=True)[0][m] == (M+mu)/2


def rolling_and_sliding():
    a, F, s, c = symbols('a F s c', positive=True)
    out = solve([Eq(m*g*s - F, m*a), Eq(F*r, c*m*r**2*a/r)], [a, F], dict=True)[0]
    assert same(out[a], g*s/(1+c))
    assert (out[a].subs(c, 1)/out[a].subs(c, Rational(2, 5))).simplify() == Rational(7, 10)
    # Ladder: the middle is at (L/2)(cos θ, sin θ). The wall lets go where x'' = 0.
    th, th0 = symbols('theta theta0', positive=True)
    w2 = 3*g/L*(sin(th0) - sin(th))          # θ'² from the energy
    acc = diff(w2, th)/2                      # θ''
    inertia = m*L**2/12 + m*L**2/4
    assert same(inertia*w2/2, m*g*L/2*(sin(th0) - sin(th)))
    xpp = -L/2*(cos(th)*w2 + sin(th)*acc)
    assert same(xpp/cos(th), Rational(3, 4)*g*(3*sin(th) - 2*sin(th0)))


def collisions():
    u1, u2 = symbols('u1 u2', real=True)
    out = [s for s in solve([Eq(M*v - m*v, M*u1 + m*u2), Eq((M+m)*v**2, M*u1**2 + m*u2**2)], [u1, u2], dict=True) if s[u2] != -v]
    assert len(out) == 1 and same(out[0][u2], v*(3*M - m)/(M+m))
    assert limit((out[0][u2]/v)**2, M, oo) == 9
    u = m*v/(m+M)
    assert same((m+M)*u**2/2/(m*v**2/2), m/(m+M))


def circles_and_drag():
    assert solve(Eq(g*R, 2*g*(h - 2*R)), h) == [Rational(5, 2)*R]
    c = symbols('c', positive=True)
    top = sqrt(m*g/c)
    fall = top*tanh(g*t/top)
    assert same(m*diff(fall, t), m*g - c*fall**2)
    # The bead: the slope of the potential in the turning frame vanishes at cos θ = g/(ω²R).
    th, w = symbols('theta omega', positive=True)
    U = -m*g*R*cos(th) - m*w**2*R**2*sin(th)**2/2
    assert same(diff(U, th), m*R*sin(th)*(g - w**2*R*cos(th)))


def water_and_gas():
    p, A, gamma = symbols('p A gamma', positive=True)
    force = lambda y: p*A*(L/(L-y))**gamma
    y = symbols('y')
    assert same(diff(force(y), y).subs(y, 0), gamma*p*A/L)


def steps():
    # One step of Verlet on y'' = −ω² y as a matrix: its two eigenvalues stay on the unit circle while |trace| < 2, so while hω < 2.
    w, dt, y, v = symbols('omega dt y v', positive=True)
    half = v - dt/2*w**2*y
    y2 = y + dt*half
    v2 = half - dt/2*w**2*y2
    M = Matrix([y2, v2]).jacobian([y, v])
    assert same(M.det(), 1)
    assert same(M.trace(), 2 - (dt*w)**2)
    # Sticks of length L in a zigzag under a pull F: the hinges stay on two lines, and the energy of the pull is F L (1 − cos θ).
    F, J, a = symbols('F J a', positive=True)
    assert same(diff(F*L*(1 - cos(a)), a, 2).subs(a, 0)/J, (F*L/2 + F*L/2)/J)
    # Bobs of mass m between bars of length L that go out to either side by u: each bar leans by 2u/L.
    u = symbols('u')
    assert same(diff(F*L*(1 - cos(2*u/L)), u, 2).subs(u, 0)/m, 2*(F/L + F/L)/m)


def resonance():
    c, w = symbols('c omega', positive=True)
    from sympy import I
    gain = (k + I*c*w)/(k - m*w**2 + I*c*w)
    assert same((gain*gain.conjugate()).expand(complex=True), ((k**2 + c**2*w**2)/((k - m*w**2)**2 + c**2*w**2)).expand(complex=True))
    modes = Matrix([[g/L + k/m, -k/m], [-k/m, g/L + k/m]]).eigenvals()
    assert {simplify(e) for e in modes} == {g/L, simplify(g/L + 2*k/m)}
    # Kapitza: θ → θ − (a/L) sin θ cos Ωt in θ'' = (g/L − (aΩ²/L) cos Ωt) sin θ, averaged over the shake.
    a, W, th = symbols('a W theta', positive=True)
    ripple = a/L*sin(th)*cos(W*t)
    pull = integrate((-a*W**2/L*cos(W*t)*cos(th)*ripple), (t, 0, 2*pi/W))*W/(2*pi)
    hill = m*(a*W)**2*sin(th)**2/4
    assert same(m*L**2*pull, -diff(hill, th))


def frames_and_chain():
    a = symbols('a', positive=True)
    slide = a*cosh(t*sqrt(g/L))
    assert same(L*diff(slide, t, 2), g*slide)
    assert same(slide.subs(t, sqrt(L/g)*acosh(L/a)), L)


def statics():
    # The whole Warren truss by its joints: four bays of width b, height h, W hung from the middle of the lower side.
    b, W = symbols('b W', positive=True)
    knots = [(i*b, 0) for i in range(5)] + [((i+Rational(1, 2))*b, h) for i in range(4)]
    bars = [(0, 1), (1, 2), (2, 3), (3, 4), (5, 6), (6, 7), (7, 8)] + [e for i in range(4) for e in ((i, 5+i), (5+i, i+1))]
    S = symbols('S:%d' % len(bars))
    Ax, Ay, By = symbols('Ax Ay By')
    pull = [[0, 0] for _ in knots]
    for s, (i, j) in zip(S, bars):
        dx, dy = knots[j][0]-knots[i][0], knots[j][1]-knots[i][1]
        size = sqrt(dx**2+dy**2)
        for n, way in ((i, 1), (j, -1)):
            pull[n][0] += way*s*dx/size
            pull[n][1] += way*s*dy/size
    pull[0][0] += Ax
    pull[0][1] += Ay
    pull[4][1] += By
    pull[2][1] -= W
    out = solve([e for row in pull for e in row], [*S, Ax, Ay, By], dict=True)[0]
    # The lower bar beside the middle, and the upper one above the middle.
    assert same(out[S[1]], W/2*Rational(3, 2)*b/h)
    assert same(out[S[5]], -W*b/h)


def light():
    n1, n2, a, b, n, A = symbols('n1 n2 alpha beta n A', positive=True)
    # Fresnel: what comes back and what goes on add up to all, for both polarisations.
    ca, cb = symbols('ca cb', positive=True)
    for back, on in (((n1*ca - n2*cb)/(n1*ca + n2*cb), 2*n1*ca/(n1*ca + n2*cb)), ((n1*cb - n2*ca)/(n1*cb + n2*ca), 2*n1*ca/(n1*cb + n2*ca))):
        assert same(back**2 + n2*cb/(n1*ca)*on**2, 1)
    # Prism: the bend asin(n sin β) + asin(n sin(A − β)) − A is stationary at β = A/2, and least there for glass.
    bend = asin(n*sin(b)) + asin(n*sin(A-b)) - A
    assert same(diff(bend, b).subs(b, A/2))
    assert diff(bend, b, 2).subs(b, A/2).subs({n: 1.52, A: 1.0472}).evalf() > 0


def orbits():
    GM, s, a, q = symbols('GM s a q', positive=True)
    size = solve(Eq(s**2*GM/r/2 - GM/r, -GM/(2*a)), a)[0]
    assert same(size, r/(2 - s**2))
    # Force 1/rⁿ with fixed angular momentum: the wobble about the circle.
    f, l = symbols('f ell', positive=True)
    whole = l**2/r**3 - f/r**q               # r''
    circle = solve(Eq(l**2, f*r**(3-q)), f)[0]
    wobble = -diff(whole, r).subs(f, circle)
    assert same(wobble/(l/r**2)**2, 3 - q)
    # Slingshot: a hyperbola with speed u and offset b turns the way by 2 arctan(GM/(b u²)).
    b, u = symbols('b u', positive=True)
    e = sqrt(1 + (b*u**2/GM)**2)
    assert same(tan(asin(1/e)), GM/(b*u**2))


def changing_mass():
    u, m0, rate = symbols('u m0 rate', positive=True)
    left = m0 - rate*t
    speed = u*log(m0/left)
    assert same(left*diff(speed, t), u*rate)
    # Raindrop: m = c x³ and v² = 2 a x, with a = g/7.
    a, c = symbols('a c', positive=True)
    p = c*x**3*sqrt(2*a*x)
    rate_of_p = diff(p, x)*sqrt(2*a*x)
    assert solve(simplify(rate_of_p/(c*x**3)) - g, a) == [g/7]


def moments():
    """Area, middle and moment of a polygon by the sums that js/planar-shapes.js uses, against the integrals over a triangle."""
    a, b, c = symbols('a b c', positive=True)
    p = [(0, 0), (a, 0), (b, c)]
    s, q = symbols('s q')
    X, Y = s*a + q*b, q*c                     # the triangle as s + q ≤ 1
    over = lambda f: integrate(integrate(f*a*c, (s, 0, 1-q)), (q, 0, 1))
    area = second = 0
    for i in range(3):
        (x0, y0), (x1, y1) = p[i], p[(i+1) % 3]
        cross = x0*y1 - x1*y0
        area += cross/2
        second += cross*(x0*x0 + x0*x1 + x1*x1 + y0*y0 + y0*y1 + y1*y1)/12
    assert same(area, over(1)) and same(second, over(X**2 + Y**2))


if __name__ == '__main__':
    for check in (pendulums_and_springs, pulleys_and_gears, rolling_and_sliding, collisions, circles_and_drag, water_and_gas, steps, resonance,
                  frames_and_chain, statics, light, orbits, changing_mass, moments):
        check()
        print(check.__name__.replace('_', ' '), 'checked')
