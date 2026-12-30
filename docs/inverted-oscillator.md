# Catching an inverted oscillator

A spring that pushes away from the origin needs active control. Its potential
energy −½mλ²x² is a hill, and the mass starts somewhere on its side. In the
[lab](../labs/inverted-oscillator/), drag the mass along the hill and let go.
In the plot below, drag the ring to choose its velocity as well.

Try **Overshoot**. The mass starts at 0.30 m and moves outwards. It slides past
0.6 m before a full push turns it round and brings it back. How far it strays and
whether it can be caught are different questions.

## The recovery boundary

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

Choose **From rest**, then **Moving outwards**. Both start at 0.6 m, and
v = λx gives twice the initial G of a release from rest. With a push of 1 N, B is
0.5 m, so G = 0.3 m can be caught and G = 0.6 m can't. **No push needed** starts on the
centre line, where the mass coasts from the first moment.

The lab fixes λ at 1 s⁻¹. The ring marks the launch and the dot marks the mass now.
Its path covers five seconds, in one colour under the push and in the other while it
coasts. The two arrows compare the push with the spring's force λ²x, which points
outwards. The hill shows energy against position. It isn't a track that the mass rolls on.
The axes of the lower plot use different units, and both pictures end at ±2.

## JavaScript

```js
import { invertedOscillator } from './js/cmkit.js';

const m = invertedOscillator(0.5, 0, 2, 4); // x, v, λ, Fmax in SI units
m.status;                                  // 'recoverable'
m.captureTime;                             // log(2) / 2 seconds
m.at(m.captureTime);                       // x = 0.375 m, v = −0.75 m/s
```

The [implementation](../js/inverted-oscillator.js) returns the signed
control parameter F as `force` and `Infinity` for the capture time of a
`boundary` or `escaping` launch. Time must be finite and non-negative.
The classification uses the supplied floating-point values directly, so
rounding matters close to a boundary. The lab counts position, velocity
and force in twentieths of their SI units to make edge comparisons exact
for its sliders. The equations are linear under that common rescaling.

The [tests](../tests/inverted-oscillator.test.mjs) compare against the
shifted hyperbolic solution for constant force, check release and subsequent
coasting, and exercise both signs, equality and nearby launches. Absolute
tolerance for the example positions, velocities and times is 10⁻¹² in SI units.

## Lean proof

The [inverted oscillator proof](https://github.com/TonyXTYan/physlib_ClassicalMechanics/blob/8b7200d765381c28a3b775f9196847af2f4984a9/PhyslibClassicalMechanics/Oscillators/Inverted.lean)
uses `a` for λ. The theorem `capture_iff` gives the open strip and
`least_captureTime` proves that full opposition attains the earliest
arrival on the stable line. Both concern exact real trajectories.
