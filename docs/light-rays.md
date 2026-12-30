# Rays of light through solid shapes

[`js/light-rays.js`](../js/light-rays.js) sends a beam through discs, polygons and half-planes. At each surface it splits into
what goes on and what is turned back.

```js
import { planarWorld } from './js/planar.js';
import { indexAt, refract, traceRay } from './js/light-rays.js';

refract(1, 1.5, 1);          // { beyond: 1, reflected: 0.04 }: 4 % come back from glass, head on
indexAt(1.52, 59, 450);      // 1.527…, for blue light

const { bodies } = planarWorld({ bodies: [{ shape: { polygon: [[-1, 0], [1, 0], [0, 1.7]] }, at: [0, 0], fixed: true }] });
traceRay({ x: -3, y: 0.2, angle: 0.2 }, bodies, () => ({ n: 1.52 }));
// [{ x0, y0, x1, y1, power }, …]
```

Give `traceRay` a function that says what a shape is made of: `{ n, abbe }`, `{ mirror: true }`, or `null` for something that stops the light.

## Equations

With $n_1$ and $n_2$ on the two sides and the angles from the normal, Snell's law is $n_1\sin\alpha=n_2\sin\beta$. If that would need
$\sin\beta>1$, all of the light turns back. Fresnel's formulas give the share that is turned back for the two polarisations,

$$
r_s=\frac{n_1\cos\alpha-n_2\cos\beta}{n_1\cos\alpha+n_2\cos\beta},\qquad r_p=\frac{n_1\cos\beta-n_2\cos\alpha}{n_1\cos\beta+n_2\cos\alpha}
$$

and unpolarised light gets $(r_s^2+r_p^2)/2$. The index depends on the colour with Cauchy's $n=A+B/\lambda^2$. $B$ follows
from the Abbe number $V=(n_D-1)/(n_F-n_C)$, which is what makers of glass print in their lists.

## Limits

- Rays only: no interference, no diffraction and no phase. A beam that has been reflected at a slant is partly polarised, but the next surface
  takes it as unpolarised again.
- Cauchy's formula is good to about the third decimal in visible light, and no use near an absorption line.
- Pieces with less than 0.4 % of the beam are dropped, and no more than 400 are followed. Both can be changed.
- Nothing is absorbed on the way.

For light as a wave see [EMKit](https://github.com/TonyXTYan/EMKit).

## Checks

The [tests](../tests/light-rays.test.mjs) look at Snell's law, 4 % at normal incidence, Brewster's angle, the critical angle, the shift
by a slab, the least bend of a prism, and that all of the light that goes into a ball comes out again. [Lean](../lean/Planar.lean) proves that
what goes on and what is turned back add up to one for both polarisations, and [SymPy](../symbolic/planar.py) does so again and
finds the prism's least bend.
