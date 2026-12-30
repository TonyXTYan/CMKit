# Will two coupled oscillators settle?

Take two displacements x and y in metres, measured in an inertial frame. Each
acceleration depends on both displacements and on its own velocity.

    x″ + 2g x′ + a x + b y = 0
    y″ + 2h y′ + c x + d y = 0

The damping rates g and h are positive, in s⁻¹. The four coefficients a, b, c
and d are stiffnesses per unit mass, in s⁻². The direct terms a and d must be
positive. Each cross coupling can have either sign, as when independent
actuators respond to the other displacement. This linear model assumes an
instantaneous response and constant real coefficients.

## Example

```js
import { coupledStability } from './js/cmkit.js';

const system = { a: 1, b: 1, c: -3, d: 4, g: 0.5, h: 1 };
coupledStability(system);
// { product: -3, lower: -6, upper: 4, omega2: 2, stable: true }
```

Here the stiffness matrix has complex eigenvalues. Both displacements still
decay. Change c to −6 and an undamped oscillation appears at √2 rad/s.
At c = 4 there is a static displacement that persists forever.

| Field | Meaning |
| --- | --- |
| `product` | Signed cross-coupling product b c, in s⁻⁴ |
| `lower`, `upper` | Open limits on the product for decay of every solution, in s⁻⁴ |
| `omega2` | Squared angular frequency Ω² at the lower limit, in s⁻² |
| `stable` | True precisely when the computed product lies strictly between the two limits |

Decay here means asymptotic decay. A transient can grow. The test gives no
nonlinear prediction after an instability.

## The limits

Try displacements proportional to exp(zt). The determinant of the two
amplitude equations gives the polynomial

    p(z) = (z² + 2gz + a)(z² + 2hz + d) − bc
         = z⁴ + A z³ + B z² + C z + D,
    A = 2(g+h),   B = a+d+4gh,   C = 2(gd+ha),   D = ad−bc.

For a monic quartic the Routh–Hurwitz criterion puts all roots in the open
left half-plane precisely when the coefficients are positive, AB > C and
ABC − C² − A²D > 0. Here A, B, C are positive and
AB − C = 2(ga + hd + 4gh(g+h)) is positive. Write

    Ω² = C/A = (gd + ha)/(g+h),
    L = −gh [((a−d)/(g+h))² + 4Ω²].

Then ABC − C² − A²D = A²(bc − L). Together with D > 0 this gives
**L < bc < ad**. At bc = L the two roots ±iΩ satisfy p(z) = 0.
At bc = ad the constant term vanishes and z = 0 is a root.

## Other backends

Call `coupled_stability(a, b, c, d, g, h)` in Python, Julia or Rust.
In Python import it from `python.oscillations`. In Julia include
[`julia/oscillations.jl`](../julia/oscillations.jl) and use `.Oscillations`.
In Rust include [`rust/oscillations.rs`](../rust/oscillations.rs) as a module
and check the returned `Result`. In Wolfram Language load
[`wolfram/Oscillations.wl`](../wolfram/Oscillations.wl) and use
`CoupledStability[a,b,c,d,g,h]`. The five fields have the same names.

Use finite inputs. The binary64 implementations reject overflow in the results
and a nonzero product or limit rounded to zero. Wolfram Language also accepts
exact real numbers. The numerical test compares rounded values without an
arbitrary tolerance. Near a boundary, check the original coefficients at
higher precision before deciding stability.

## Numerical and formal checks

Order the damping rates as s ≥ t and put r = t/s. Take u as the stiffness
weighted by s in Ω² and v as the other. For Y = (v−u)/(1+r) the two terms
needed are Ω² = u + rY and gh((a−d)/(g+h))² = Y(rY).
If the ratio becomes subnormal, applying √t/√s twice can preserve both terms.
A power-of-two rescaling protects the weighted frequency and the lower limit
during intermediate calculations. [The kit proof](../lean/CoupledStability.lean)
checks the algebra in exact arithmetic.

[The companion proof](https://github.com/TonyXTYan/physlib_ClassicalMechanics/blob/f18f1202149481bfac7034aa854463abe64aafd8/PhyslibClassicalMechanics/Oscillators/Coupled.lean)
proves the determinant, reduction of the Hurwitz inequalities and the two
boundary cases. The general Routh–Hurwitz theorem is a separate input.

[SymPy](../symbolic/coupled_stability.py) computes the characteristic polynomial
of the four-dimensional state matrix directly. [Julia](../tests/oscillations.jl)
checks its eigenvalues for nine cases, treating a largest real part of magnitude
below 10⁻¹⁰ s⁻¹ as zero in this test. Numerical checks for extreme scales use
relative tolerance 2 × 10⁻¹⁴ or exact checks for the smallest subnormal limits.

```sh
npm test
python3 -m unittest discover -s tests -p 'test_coupled_stability.py'
rustc --test rust/oscillations.rs -o /tmp/oscillations && /tmp/oscillations
julia tests/oscillations.jl
mathics -q -f tests/oscillations.wl
python3 symbolic/coupled_stability.py
lean lean/CoupledStability.lean
```
