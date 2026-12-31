# Pictures and films

This branch holds the pictures and films of the site and shares no history with `main`. Never merge it. `assets-only.lock` on `main` names the commit that the site takes.

`media/labs/NAME.webp` is the picture of a lab on its card, 640 by 400, and `media/labs/NAME.mp4` the clip that plays over it, 960 by 600 and 9.7 s, which starts with the same picture and loops. `media/labs/record.mjs` draws both with the lab's own code. The mechanics sandbox's is its scene Everything moves everything from 1.1 s on, in the look Chalk and paper, dark. The inverted oscillator's is the lab on its autopilot.

`media/intro-960.mp4` and its still `media/intro-960.webp` are temporary, until the kit has a film of its own. `media/intro.html` draws them: open it in a browser.

## Benchmark results

- [GPU compute and bottle simulation, 30 December 2026](benchmarks/gpu/3f588ad/README.md) includes the profile CSV, raw measurements and validation logs.
