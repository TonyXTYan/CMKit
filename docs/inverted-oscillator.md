# Catching an inverted oscillator

Balance a cat on a pole. The pole stands on a cart, and you slide the cart. In the
[lab](../labs/inverted-oscillator/) gusts push the cat, a little harder each time. Sooner or
later it falls, and the lab then tells you something odd: you had lost it before it fell.

## Why a pole is an inverted oscillator

Let x be the position of the cat, h that of the cart and L the length of a light pole.
Gravity tips the pole further the more it leans. For a small lean

    x″ = (g/L)(x − h) = λ² x − F,      λ = √(g/L),   F = λ² h.

So this is a spring that pushes outwards, with the place of the cart as the force on it. If
the rail lets the cart go no further than R either way, then |F| ≤ λ² R.

The point x + v/λ says where the cat is heading. Call it the **tipping point**. It obeys

    (x + v/λ)′ = λ (x + v/λ − h),

so it runs away from the cart. Keep the cart past it, on the far side from the middle, and the
tipping point comes back, with the cat after it. Once it is past the end of the rail
the cart can't get beyond it, and no move saves the cat. That moment comes before the fall.
**Watch it done well** follows one rule: put the cart twice as far out as the tipping point,
and never more than 0.88 L in front of the cat.

The plot beside the game uses dimensionless axes: position x/L horizontally, velocity v/(λL)
vertically. Both axes use the same scale, so the ideal recoverable strip is where
|x/L + v/(λL)| < R/L = 1.2, and the trail turns red once the current state is no longer recoverable. The game uses the small-lean equation at every
angle, lets the pole go at a lean of 0.9 L and draws a pendulum's fall after that. It measures lengths in poles, so every pole looks the same
size and has R = 1.2 L.

A long pole is easier because it falls more slowly, on the time scale √(L/g). That is 0.39 s for
1.5 m and 0.14 s for 0.2 m. A simulated player who follows the tipping point 0.2 s late
keeps the long one up for about half a minute and the short one for under a second. People need about that
long to react, which is why a pencil is so much harder to balance than a broom.

## The moment of no return

Use an inertial frame, positive position to the right, unit mass (1 kg)
and an outward acceleration λ²x, with λ > 0 in s⁻¹. Write the applied force
in newtons as −F and its bound as Fmax > 0. For the unit mass its numerical
value is also the acceleration in m/s². There is no delay, noise or friction.
Set

    x″ = λ² x − F,      |F| ≤ Fmax,
    G = (x + v/λ)/2,    D = (x − v/λ)/2,    B = Fmax/(2λ²).

Then G′ = λG − F/(2λ) and D′ = −λD + F/(2λ). Without control, G grows
exponentially and D decays. The shaded region in the position–velocity
plane is |G| < B. Its centre line G = 0 is the set of states from which the
mass approaches the origin with the force switched off.

For positive G₀, multiplying the first equation by exp(−λt) and integrating
gives G(t) ≥ B + (G₀ − B) exp(λt). The choice F = Fmax attains equality.
Reflect both position and velocity for a negative start. At |G₀| = B the
best possible control holds the growing coordinate fixed. Beyond B it cannot
stop growth. Strictly inside the strip, the minimum time to the stable line is

    T = −log(1 − |G₀|/B) / λ.

This time diverges on approach to either edge. A start on the centre line
takes zero time. The controller releases at T and lets the remaining D decay.
Usually the mass only reaches the origin in the limit of infinite time.

For the game B = R/2 and G is half the tipping point.

## JavaScript

```js
import { invertedOscillator } from './js/cmkit.js';

const m = invertedOscillator(0.5, 0, 2, 4); // x, v, λ, Fmax in SI units
m.status;                                  // 'recoverable'
m.captureTime;                             // log(2) / 2 seconds
m.at(m.captureTime);                       // x = 0.375 m, v = −0.75 m/s
```

`forcedOscillator(x, v, λ, F, time)` gives the exact motion under a constant force. The game moves the
cart 240 times a second and joins these pieces.

The [implementation](../js/inverted-oscillator.js) returns the signed
control parameter F as `force` and `Infinity` for the capture time of a
`boundary` or `escaping` launch. Time must be finite and non-negative.
The classification uses the supplied floating-point values directly, so
rounding matters close to a boundary.

## Other backends

The other implementations of `invertedOscillator` take the same four arguments followed by the
sample time in seconds. Each result includes the classification, bound,
capture time and sampled position, velocity, growing coordinate and F.

| Language | Entry point | Invalid inputs |
| --- | --- | --- |
| [Python](../python/inverted_oscillator.py) | `inverted_oscillator(x, v, rate, max_force, t)` | `ValueError` |
| [Rust](../rust/inverted_oscillator.rs) | `inverted_oscillator(x, v, rate, max_force, t)` | `Err` |
| [Julia](../julia/inverted_oscillator.jl) | `InvertedOscillator.inverted_oscillator(x, v, rate, max_force, t)` | `ArgumentError` |
| [Wolfram Language](../wolfram/InvertedOscillator.wl) | `InvertedOscillator[x, v, rate, maxForce, t]` | `$Failed` |

For example, `inverted_oscillator(0.3, 0.6, 1, 1, 1)` in Python returns
a recoverable state with `x` about 0.625 m and `capture_time` about
2.303 s. For the forced segment write u = λt, and b = sign(G₀) B.
Then G = G₀ + (G₀ − b)(exp(u) − 1) and D = D₀ exp(−u) − b(exp(−u) − 1).
Use `expm1` or its equivalent for short pulses. At release set G to zero
and propagate D by exponential decay for the remaining time. Equality at
the boundary is handled separately to avoid multiplying zero by a growing
exponential. Extremely large escaping trajectories can overflow.

### Very short pulses

A dimensionless quantity can underflow while the physical time or impulse
remains measurable. For q = |G₀|/B below 10⁻¹⁶, the leading term of the
capture time is |G₀|/(Bλ). Its relative correction starts at q/2. Evaluating
the denominator first keeps this time even when q rounds to zero. If the
time itself rounds to zero for a non-zero growing coordinate, the numerical
backends reject that input.

For λt below 10⁻⁸, evaluate the impulse (λ²x − F)t directly and advance
the position by t times the mean of the initial and final velocities.
In the exact solution the factors sinh(u)/u and 2(cosh(u) − 1)/u², with
u = λt, differ from one by less than 2 × 10⁻¹⁷ here. This controls the
coefficients. Near cancellation between terms can still cost relative
precision. At release the velocity follows from v = −λx.

With x = 2 × 10⁻¹⁰⁰ m, v = 0, λ = 10⁻¹⁵⁰ s⁻¹ and Fmax = 1 N,
the capture time is about 2 × 10⁻²⁵⁰ s. At 10⁻²⁵¹ s, λt rounds
to zero in binary64, yet the velocity is about −10⁻²⁵¹ m/s. The tests
check both signs within 10⁻¹² relative tolerance.

## Checks

The [tests](../tests/inverted-oscillator.test.mjs) compare against the
shifted hyperbolic solution for constant force, check release and subsequent
coasting, and exercise both signs, equality and nearby launches. They also join
short pieces of constant force and hold the tipping point still over the cart. Absolute
tolerance for the example positions, velocities and times is 10⁻¹² in SI units.

The [SymPy check](../symbolic/inverted_oscillator.py) differentiates both
segments and checks continuity of position and velocity at release.
[Lean](../lean/InvertedOscillator.lean) checks composition of two forced
steps, conservation of the shifted mode product and the release update,
assuming reciprocal exponential factors in exact arithmetic.

Run from the repository root.

```sh
npm test
python3 -m unittest discover -s tests -p 'test_inverted_oscillator.py'
rustc --test rust/inverted_oscillator.rs -o /tmp/cm-inverted && /tmp/cm-inverted
julia tests/inverted_oscillator.jl
mathics -q -f tests/inverted_oscillator.wl
python3 symbolic/inverted_oscillator.py
lean lean/InvertedOscillator.lean
```

## Lean proof

The [inverted oscillator proof](https://github.com/TonyXTYan/physlib_ClassicalMechanics/blob/8b7200d765381c28a3b775f9196847af2f4984a9/PhyslibClassicalMechanics/Oscillators/Inverted.lean)
uses `a` for λ. The theorem `capture_iff` gives the open strip and
`least_captureTime` proves that full opposition attains the earliest
arrival on the stable line. Both concern exact real trajectories.
