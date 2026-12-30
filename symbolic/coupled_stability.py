"""Check the coupled stability interval from the first-order state matrix."""
from sympy import I, Matrix, expand, factor, symbols

a, d, g, h = symbols("a d g h", positive=True)
b, c, w = symbols("b c w", real=True)
z = symbols("z")

# The first two coordinates are displacements and the last two velocities.
M = Matrix([[0, 0, 1, 0], [0, 0, 0, 1], [-a, -b, -2*g, 0], [-c, -d, 0, -2*h]])
p = M.charpoly(z)
one, A, B, C, D = p.all_coeffs()
assert one == 1
assert expand(p.as_expr() - ((z**2+2*g*z+a)*(z**2+2*h*z+d)-b*c)) == 0
assert expand(A*B-C - 2*(g*a+h*d+4*g*h*(g+h))) == 0
omega2 = (g*d+h*a)/(g+h)
lower = -g*h*(((a-d)/(g+h))**2+4*omega2)
assert factor(A*B*C-C**2-A**2*D - 4*(g+h)**2*(b*c-lower)) == 0
assert D == a*d-b*c
# Both real and imaginary parts vanish at the oscillatory endpoint.
real, imag = p.as_expr().subs(z, I*w).as_real_imag()
assert factor(real.subs({w**2: omega2, b*c: lower})) == 0
assert factor((imag.expand()/w).expand().subs(w**2, omega2)) == 0
print("Matrix determinant, Hurwitz minors and imaginary-axis roots passed")
