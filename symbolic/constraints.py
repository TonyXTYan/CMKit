"""Fixed-distance projections. Exact isolated bonds and explicit residuals for coupled bonds."""
from typing import NamedTuple

from sympy import Dummy, Matrix, Rational, nsolve, simplify, sqrt, sympify, zeros


class State(NamedTuple):
    q: Matrix
    v: Matrix


def _inputs(m, q, trial, bonds):
    m, q, trial = Matrix(m), Matrix(q), Matrix(trial)
    if not q.rows or not q.cols or m.shape != (q.rows, 1) or q.shape != trial.shape:
        raise ValueError("Incompatible shapes")
    if any(x.is_nonpositive for x in m):
        raise ValueError("Masses must be positive")
    seen = set()
    for i, j, length in bonds:
        if i == j or not all(type(x) is int and 0 <= x < q.rows for x in (i, j)):
            raise ValueError("Invalid bond indices")
        key = min(i, j), max(i, j)
        if key in seen or sympify(length, strict=True).is_nonpositive:
            raise ValueError("Duplicate bond or invalid length")
        seen.add(key)
        d = q.row(i)-q.row(j)
        if simplify(d.dot(d)-length**2).is_zero is False:
            raise ValueError("Initial bond length violated. Use exact lengths")
    return m, q, trial


def _shift(m, q, trial, bonds, multipliers):
    out = Matrix(trial)
    for (i, j, _), s in zip(bonds, multipliers):
        d = q.row(i)-q.row(j)
        out[i, :] += s*d/m[i]
        out[j, :] -= s*d/m[j]
    return out


def shake_equations(m, q, trial, bonds):
    """Return multiplier symbols, candidate positions and squared-distance residuals."""
    m, q, trial = _inputs(m, q, trial, bonds)
    multipliers = [Dummy(real=True) for _ in bonds]
    out = _shift(m, q, trial, bonds, multipliers)
    residuals = []
    for i, j, length in bonds:
        r = out.row(i)-out.row(j)
        residuals.append(r.dot(r)-length**2)
    return multipliers, out, Matrix(residuals)


def shake(m, q, trial, bonds):
    """Take the forward root for disjoint bonds. Coupled bonds require numerical coefficients."""
    m, q, trial = _inputs(m, q, trial, bonds)
    multipliers, out, residual = shake_equations(m, q, trial, bonds)
    if not bonds:
        return trial
    if len({i for bond in bonds for i in bond[:2]}) == 2*len(bonds):
        roots = []
        for i, j, length in bonds:
            r, d = trial.row(i)-trial.row(j), q.row(i)-q.row(j)
            a = r.dot(d)
            disc = a**2 - d.dot(d)*(r.dot(r)-length**2)
            if a.is_nonpositive or disc.is_nonpositive:
                raise ValueError("No regular local SHAKE projection")
            roots.append((sqrt(disc)-a)/(d.dot(d)*(1/m[i]+1/m[j])))
    else:
        roots = nsolve(list(residual), multipliers, [0]*len(bonds), prec=40)
    result = simplify(out.subs(dict(zip(multipliers, roots))))
    for i, j, _ in bonds:
        if (result.row(i)-result.row(j)).dot(q.row(i)-q.row(j)).is_nonpositive:
            raise ValueError("Bond rotated too far")
    return result


def rattle(m, q, v, h, force, bonds):
    """One constrained Verlet step. The final velocity projection is a linear solve."""
    m, q, v = _inputs(m, q, v, bonds)
    h = sympify(h, strict=True)
    for i, j, _ in bonds:
        if simplify((q.row(i)-q.row(j)).dot(v.row(i)-v.row(j))).is_zero is False:
            raise ValueError("Initial velocities must be tangent")
    if h.is_zero:
        return State(q, v)

    def kick(x):
        f = Matrix(force(x.copy()))
        if f.shape != q.shape:
            raise ValueError("Expected one force vector per body")
        return Matrix(q.rows, q.cols, lambda i, j: h*f[i, j]/(2*m[i]))

    mid = v+kick(q)
    trial = q+h*mid
    after = shake(m, q, trial, bonds)
    end = mid+(after-trial)/h+kick(after)
    if not bonds:
        return State(after, end)
    multipliers = [Dummy(real=True) for _ in bonds]
    out = _shift(m, after, end, bonds, multipliers)
    residual = Matrix([(after.row(i)-after.row(j)).dot(out.row(i)-out.row(j)) for i, j, _ in bonds])
    rhs = -residual.subs(dict.fromkeys(multipliers, 0))
    coeff = residual.jacobian(multipliers).inv()*rhs
    return State(after, simplify(out.subs(dict(zip(multipliers, coeff)))))


if __name__ == "__main__":
    m = [1, 1]
    q, v = Matrix([[-1,0],[1,0]])/2, Matrix([[0,-1],[0,1]])/2
    bonds = [(0, 1, 1)]
    step = rattle(m, q, v, Rational(1,5), lambda x: zeros(*x.shape), bonds)
    assert step.q.row(1) == Matrix([[sqrt(6)/5,Rational(1,10)]])
    assert step.v.row(1) == Matrix([[-Rational(1,10),sqrt(6)/5]])
    z = shake([1,1,1], [[0],[1],[2]], [[0],[1],[3]], [(0,1,1),(1,2,1)])
    assert all(abs(x-Rational(1,3)-i) < 1e-20 for i,x in enumerate(z))
    print("Exact rotating bond and coupled SHAKE projection checked")
