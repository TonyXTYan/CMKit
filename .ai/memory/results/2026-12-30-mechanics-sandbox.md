---
date: 2026-12-30
status: settled
---

# Mechanics sandbox

Tony asked for a sandbox with the classic exam problems as presets and some wild scenes, a bit like Algodoo. He
added friction, collisions, circles, resonance, spinning frames, statics, changing mass and orbits, a guess before each
run, force arrows and graphs, and a shelf of wild scenes. Gyroscopes and three dimensions stay out.

Choices, with their reasons:

- **An engine of our own** in `js/planar.js`, because a game engine trades accuracy for speed, and every number here is held against a formula.
- **Joints are solved exactly**, with a factorisation that is linear in the length of a chain. Contacts are swept over. So pendulums and trusses
  are accurate, and heaps are plausible.
- **A problem is only a scene, a reading and a formula.** The tests play all of them. A new problem needs those three and `off`, the difference that is
  allowed, with a reason in `gap` if the formula describes something simpler.
- **The drawing holds no state** (`draw.js`), so that scenes can go on slides.
- **A look is colours and a skin** (`js/lab-panel/looks.js`): how paper, ground and solid things are painted. A new one needs no change in `draw.js`, but the checks
  for contrast and colour blindness hold for it, and `panel.css` needs its colours for the panel. Tony chose Chalk and paper to open with.
- **One panel, one set of looks, any canvas** (`js/lab-panel/`). Tony asked on 30 December for the large labs of the kits to have the same theme, their controls in the panel, and
  canvases of any size with one that fills the screen. The files know nothing of mechanics, and ThermoKit copies them at a pinned commit. The size of the canvas never enters the sums.
- **Anything can be dragged** (`move.js`). Tony expected that on 30 December, and ramps, tanks and pivots could not be. What stands still moves on a description of the world as it was when the drag began, with
  all that only makes sense with it, so nothing drifts. Joined things that are dragged while the time stands still go where a mass-weighted step puts them (`world.pull`).
- **The time has a bar under the picture**, with a slider to go back (`tape.js`), because Tony asked for better controls. Settings are at the left and tools at the right, as Joule Box has them, and the picture
  and the panel fill the window as in the other kits.
- **A scene can be saved as a file and opened again** (`file.js`), because Tony asked on 31 December whether the labs can export and import. A file is what `freeze` gives, whole and in JSON, with the numbers of
  the scene on lines of their own. Whatever comes from outside, a link too, is checked against a list of every word that a description can have, and the world is built and stepped before it is opened. A
  test fails when the engine or a scene uses a word that the list lacks. A polygon with no area now stops the engine at once: before, it made a body that kept the page busy for ever.
  A state that a scene has reached can always be saved. The first version refused the toy box after six seconds: a ball was caught between its gears, the motor went on winding its rope, and the rope
  gave way by more than the check allowed. The ball now swings in front of the gears. `tests/mechanics-file-runs.test.mjs` runs every scene for 30 seconds and saves, opens and compares on the way.
- **Link, picture and files stand in one place of the panel** (`js/lab-panel/share.js`), because Tony asked for one import and export area on 31 December. It is shared, so that Joule Box has the same. The link button
  in the bar of the page stays, since every lab of the kits has it there, and copies the same address.
- **JavaScript only for now.** The load of a scene is under a third of real time, so Rust or a graphics card would only pay for heaps of
  hundreds of bodies.
- No scene or picture was copied from Algodoo.
