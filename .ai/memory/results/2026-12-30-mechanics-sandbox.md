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
- **JavaScript only for now.** The load of a scene is under a third of real time, so Rust or a graphics card would only pay for heaps of
  hundreds of bodies.
- No scene or picture was copied from Algodoo.
