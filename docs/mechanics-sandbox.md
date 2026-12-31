# Mechanics sandbox

Machines to build, break and let run, and 36 exam problems that play themselves out. In the
[lab](../labs/mechanics-sandbox/) every problem asks first what you expect, then the scene runs, and then
you see your guess, what the sandbox measured and what the formula says.

## What there is

- **Wild:** a toy box, [a machine in which everything moves everything](#everything-moves-everything), triple and twenty-link pendulums, forty double pendulums that start a thousandth of a degree apart,
  a trebuchet, a double pendulum thrown by it, a falling slinky, dominoes that grow, a chain reaction, a bridge that is
  loaded with cats until it breaks, a wrecking ball, a gear train that hardly turns, jelly, and light in glass.
- **Problems:** pendulums and springs, pulleys and gears, friction and rolling, collisions, energy and circles, water and
  pressure, resonance, spinning frames, statics, light, orbits and changing mass.
- **Tools:** draw balls, boxes and other shapes, join them with springs, rods, ropes and pins, add motors, water and lamps,
  and pick what they are made of. Click a thing for its numbers. You can draw all the forces on it, drag, thrust and your hand among them, and its energy, speed, height
  or path in phase space as a graph. The link of the page keeps the scene, with what you built as it stands at that moment, as long as it isn't too big.
- **Grab:** drag anything that has a rim under the pointer. [More on that below](#moving-things-by-hand).
- **Snap**, or the G key: what you build lands on the grid, and so does what you drag while the time stands still. The lines that it uses are 12 to
  48 pixels apart, so zoom in for finer ones. Balls are whole steps wide, lamps turn by 15°, and ropes, springs, rods and pins take the middle of a thing
  when you are near it. Hold Alt for the opposite. While the time runs, dragging is by hand and doesn't snap. The sums are in [`snap.js`](../labs/mechanics-sandbox/snap.js).

## Moving things by hand

While the time runs, the hand pulls what moves with a soft spring, so you can throw it. It is made for what hangs on the thing too, so a link of a chain can lift the chain.
An arrow shows the force of the hand on the thing, from where it holds, with its size in newtons. Hold something still in the air and it is the weight of all that hangs there. It doesn't always point at the
pointer, because the hand also brakes what it holds. The square of its length grows with the force, so that a gentle lift and a throw both fit;
with the other forces shown it has their scale. While the time stands still, things are put in place without a force.
While the time stands still, a thing goes where you put it. If it is joined to others, it turns and they follow, as little as that takes when each move is weighed by its mass, and it stops
where the joints let it come no nearer.

What stands still can be dragged as well, and then the time waits until you let go: ramps, tanks and walls, and the pivots and the fixed ends of rods, ropes and springs, which have a dot while
the time stands still. Whatever only makes sense with it comes along: a pendulum with its pivot, a block with its ramp, water with its tank, all axles of a gearbox. Something that is held elsewhere too
stays joined and follows as well as it can. A wall that holds the water back against another wall can't be moved, nor can the ground.

Click a thing for a knob to turn it, for its numbers, and for buttons to nail it down, copy or remove it. The right mouse button moves the picture with every tool. A problem that was changed by hand no
longer measures, and Start over brings it back. The sums are in [`move.js`](../labs/mechanics-sandbox/move.js) and in `world.pull` and `world.heft` of [`planar.js`](../js/planar.js), and the
[tests](../tests/mechanics-move.test.mjs) check them against bars, wheels and ropes worked out on paper, and in every scene.

## Going back in time

The slider under the picture goes back through the last twenty seconds, and Play goes on from there. [`tape.js`](../labs/mechanics-sandbox/tape.js) keeps the whole world four times each second and steps
again from the last of these moments to the one that you ask for. The steps are the same, but for how contacts begin, so in the scenes that the tests try you see what you saw to a tenth of a millimetre. Where
the smallest difference grows fast, it can still go another way from there on. While a hand pulls, the moments are twenty each second and nothing is stepped again.

## Everything moves everything

One machine with no beginning and no end, in [`everything.js`](../labs/mechanics-sandbox/everything.js). It hangs on a frame on springs,
and its parts are joined in rings:

- A motor drives gears, a belt and a crank. The crank pumps trapped air, the air pushes a see-saw, the see-saw works a hydraulic press, the
  press lifts a tray of jelly, and the tray pulls on the frame that carries the motor.
- The see-saw also pulls a rope over a wheel. At its other end a weight dips into the water, where a raft with a duck floats on
  elastic cords.
- A lamp rides on the press. Its beam goes through a glass ball that swings from the see-saw and falls on a light cell, and the cell sets the
  speed of the motor. A cat with a rocket, on a chain in front of the cell, gets in the way.

It uses all eight kinds of joint and every kind of force that the engine has, but for two things that would not fit. A shaken support takes no
notice of what pushes back, and a turning floor belongs to a world seen from above. Light does not push on anything: it acts
through the cell alone. The rocket burns for about a minute and a half, and the snowball grows for ever.

**Nudge something** builds the world twice as it is at that moment, gives one part of one of them a push of about a third of a metre per second, and
lets both go on. A part gets a red rim as soon as it is a millimetre away from its twin. The [tests](../tests/mechanics-everything.test.mjs) do
this without the attraction between bodies (made up, and falling as one over the distance), which would link every pair directly: from one moment three seconds into the run, a nudge to any part
(for the jelly, four of its twelve lumps) moves all the others by more than a millimetre within three and a half seconds. From other moments the last of them can take five seconds or more. Two runs without
a nudge stay the same to the last digit. Without motor, rocket and snow the energy only goes down.

## How far to trust it

The sandbox and the formula don't share any code, except that a formula sometimes says how long to watch, or how
long a plank to draw. The scene is only a description of bodies and joints, the
[planar world](planar.md) moves it, and a stopwatch or ruler reads the result, which is then held against the
answer. The [tests](../tests/play-problems.mjs) play each problem as it starts, with every slider at both ends and with three sets of other
numbers. They fail if the two differ by more than this:

| Problem | Formula | Largest difference allowed |
| --- | --- | --- |
| Pendulum | $2\pi\sqrt{L/g}\,/\,\mathrm{agm}(1,\cos(\theta_0/2))$ | 0.01 % |
| Swinging stick | the same with $2L/3$ for $L$ | 0.01 % |
| Bouncing on a spring | $2\pi\sqrt{m/k}$ | 0.01 % |
| Two weights and a pulley | $a=(M-m)g/(M+m+W/2)$ | 0.001 % |
| Lifting with a loose pulley | $(M+\mu)/2$ | 0.2 % |
| A gearbox | ratio of the teeth | 0.1 % |
| Block on a ramp | $a=g(\sin\alpha-\mu\cos\alpha)$ | 0.001 % |
| Hoop against ball | $a=g\sin\alpha/(1+k)$ | 0.1 % |
| A ladder slides down | leaves the wall at $2/3$ of its height | 1.2 % |
| Newton’s cradle | as many as went in | none |
| Small ball on a big one | $v(3M-m)/(M+m)$ | 0.1 % |
| Bullet into a block | $u=mv/(m+M)$, then $u^2/2g$ | 0.1 % |
| Loop the loop | $5R/2$ | 0.2 % |
| Cannon | $v\cos\alpha\,t$ | 0.1 % |
| Bead on a spinning hoop | $\cos\theta=g/\omega^2R$ | 0.5 % |
| Falling through air | $\sqrt{mg/c}$ | 0.1 % |
| Floating block | $\rho/\rho_{water}$ | 0.3 % |
| Overboard | Archimedes before and after | 1.2 % |
| Hydraulic press | $MA_1/A_2$ | 0.6 % |
| Bouncing on air | $2\pi\sqrt{mL/\gamma pA}$ | 0.1 % |
| A spring that is shaken | amplitude of a driven oscillator | 0.5 % |
| Two pendulums and a weak spring | $\pi/(\omega_2-\omega_1)$ | 0.6 % |
| Standing on its head | Kapitza’s average | 2.5 % |
| Rolling across a turntable | $\Omega R/v$ | 0.2 % |
| Foucault’s pendulum | $T/(4\sin\varphi)$ | 0.1 % |
| A chain slides off a table | $\sqrt{L/g}\,\mathrm{arcosh}(L/a)$ | 4 % |
| See-saw | $DM/m$ | 0.2 % |
| A bridge of bars | method of sections | 0.1 % |
| Light into glass | $\sin\alpha=n\sin\beta$ | rounding |
| Trapped light | $\arcsin(1/n)$ | 0.1 % |
| The least that a prism bends | $2\arcsin(n\sin(A/2))-A$ | 0.1 % |
| A year | $T\propto(2-s^2)^{-3/2}$ | 0.01 % |
| Slingshot | $\delta=2\arctan(GM/bu^2)$ | 0.4 % |
| If gravity weren’t inverse square | $2\pi/\sqrt{3-n}$ | 0.2 % |
| Rocket | $u\ln(m_0/m_1)$ | 0.2 % |
| A raindrop that grows | $g/7$ | 0.1 % |

Up to about half a per cent is how well the sandbox reads its own result: a search stops after enough steps, or a body still moves
a little. Where a problem allows more, the formula describes something simpler than the scene, and the lab says so
beside the answer:

- the ladder and the chain have a thickness, and the chain also has links and a rounded edge to slide over
- the pendulum on its head and the coupled pendulums have formulas for small and slow motions only
- the raft still bobs when the water level is read

These are left out everywhere: the air (unless a scene says otherwise), waves that push back on what floats, the water that a
moving body drags along, bending and denting. The ripples and the bubbles are only drawn. The wild scenes have no formula to be
held against. For them the tests check that they run for five seconds and stay finite, that the chain reaction ends
with the duck in the pool and that the trebuchet hits its tower. All scenes are also
[pulled about by a hand that nobody steers](../tests/mechanics-hands.test.mjs): joints must hold, pistons must stay in their cylinders, and once the hand
lets go the energy may not grow. After a while a double pendulum or a tower that falls depends on the
last digit of every number, so take these as one way that it can go. The [planar world](planar.md#limits) lists the
rest of its limits.

Light follows [rays](light-rays.md). For waves, interference and polarisation there is [EMKit](https://github.com/TonyXTYan/EMKit).

## Where the formulas come from

**How it is worked out**, under each answer, gives the steps. [SymPy](../symbolic/planar.py) does the algebra again from the
equations of motion or balance. That covers all of the formulas but the plain ones for free fall, the teeth of gears, the see-saw,
the floating block, Snell's law, the turntable and Foucault's pendulum. An optional [Wolfram Language script](../tests/planar.wl)
solves five of them by numbers and gets the same.

## Share a scene, save it and open it again

**Share and save** in the panel has everything that leaves the sandbox or comes back: a link, the picture as a PNG, and a file.

**Save the scene** gives a file with everything in the picture: the scene, its numbers, your guess, and every thing with its place and speed at that moment. **Open a
scene** brings it back, or drop the file on the picture. Undo then returns to what was there before, with the last seconds on the slider, the trails and the graph. A link holds the same, but only up to 7000 characters, with seven digits of each number. A file has no
such limit and keeps every digit.

The file is JSON. Its first lines can be read and changed by hand:

```json
{
  "format": "cmkit-sandbox",
  "version": 1,
  "scene": "pendulum",
  "numbers": { "length": 2, "angle": 60 },
  "guess": null,
  "edited": false,
  "world": { "all": { "gravity": 9.81, "bodies": [] }, "time": 0 }
}
```

`world.all` is a description of a world, which `planarWorld` builds as it is. Where `edited` is false and the time is 0, the lab builds the scene
from its numbers instead, so a problem can still be guessed. One that was saved on the way goes on from there, but its guess doesn’t count.

[`file.js`](../labs/mechanics-sandbox/file.js) writes and reads these files. A file can come from anyone, so every number has to be in its range, every name has to be one that the sandbox knows, what is
joined has to touch, or the file has to say in `apart` how far it has come apart while it ran, and the world has to be built and take three steps. If not, nothing is opened. What a link holds goes through the same check.

## The panel and the canvas

A bar under the picture runs the time: start over, play, one step, the slider back in time, the speed from a tenth to four times, and undo. The settings of the scene, the look, the canvas and what the
physics says are in the panel at the left, and the tools at the right. A menu swaps the two. On a narrower window the tools are in the panel, and on a phone the panel is under the picture, which stays in view.
Space plays, R starts over, a full stop is one step, L is slow motion, G snaps to the grid, S hides the panel and F fills the screen.

The canvas fills the room beside the panel. It can also be 16:9, 4:3, square, tall, or a size of your own from 200 to 4000 pixels a side. Nothing is stretched, and the whole scene stays in
view: a larger canvas shows more of the world around it. Its size never enters the sums. A scene runs the same on any of them, but one that stops when everything has left the picture stops later
on a larger one. The choice is remembered, and it is in the link.

The panel, the looks and the canvas are in [`js/lab-panel/`](../js/lab-panel/README.md), which other kits can copy.

## The looks

The menu Look changes how things are drawn, and nothing else. [`js/lab-panel/looks.js`](../js/lab-panel/looks.js) holds them, each with a dark and a light theme, and
[`looks.js`](../labs/mechanics-sandbox/looks.js) of the sandbox adds the colours of what only mechanics draws:

- **Chalk and paper**: a dark grey board in the dark, squared paper in the light. What cannot move is hatched, as in a textbook.
- **Toys**: painted wood and plastic with a shadow behind it.
- **Brass and mahogany**: like the instruments that mechanics used to be shown with. Turned metal shines in wedges that stay put while the wheel turns.
- **Plain**: flat colours.

The light always comes from the upper left. Scenes about light are shown in a dark room, on a light page too, because rays add up and paper is white already.
In each look the words have a contrast of at least 4.4 to 1 on their paper, and the arrows for force, velocity and the sum differ for people who lack one of the
three kinds of cone (by the matrices of [Machado and others, 2009](https://doi.org/10.1109/TVCG.2009.113)). `tests/mechanics-looks.test.mjs` checks both.

## Using a scene elsewhere

A scene in [`practice.js`](../labs/mechanics-sandbox/practice.js), [`practice-more.js`](../labs/mechanics-sandbox/practice-more.js)
or [`wild.js`](../labs/mechanics-sandbox/wild.js) is plain data and needs no page. [`draw.js`](../labs/mechanics-sandbox/draw.js)
draws a world on any canvas and holds no state of its own, so the same scene works on a slide.

```js
import { planarWorld } from './js/planar.js';
import { sceneOf, starting } from './labs/mechanics-sandbox/scenes.js';
import { draw, fitView } from './labs/mechanics-sandbox/draw.js';
import { looks } from './labs/mechanics-sandbox/looks.js';

const scene = sceneOf('atwood'), numbers = starting(scene);
const world = planarWorld(scene.build(numbers));
const read = scene.measure(numbers);
let time;
while (time === undefined) time = read(world.step());
time;                  // what the sandbox measures, in seconds
scene.answer(numbers); // what the formula gives

const view = fitView(scene.view(numbers), canvas.width, canvas.height);
draw(canvas.getContext('2d'), world, { view, width: canvas.width, height: canvas.height, theme: looks.chalk.dark, show: {}, keep: {}, marks: [] });
```

## Run the checks

```sh
npm test
python3 symbolic/planar.py
lean lean/Planar.lean
```
