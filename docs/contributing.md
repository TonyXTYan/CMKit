# Working on CMKit

CMKit is for classical mechanics. Read the [README](../README.md) first. Build something new only when Tony asks for it.

The shared repository, UI, documentation and build conventions are still being settled. Until they are, add no
architecture and no dependency pins beyond this skeleton.

## Physics and tests

- Run `npm test` from the root with Node 22 or later. Keep the tests runnable without sibling checkouts.
- Back every number with a derivation or an independent check, such as a closed form or a second method.
  Record the tolerance. Mark a claim that was argued but not tested as inferred.
- State units, reference frame and sign conventions wherever they matter, and where an approximation stops
  working. Refuse input that a function can't handle.
- Keep physics apart from drawing. Add or update tests when behaviour changes.
- Wolfram tools may be an extra, never a requirement. The kit builds, tests and runs without them, and
  whatever comes from them needs an independent check or a label that says it has none.
- Reusable proofs belong in [physlib_ClassicalMechanics](https://github.com/TonyXTYan/physlib_ClassicalMechanics).
  Proofs about an algorithm of this kit go in a `lean/` folder here. A proof over the reals gives no bound on
  floating-point error.
- General mathematics belongs in [MathKit](https://github.com/TonyXTYan/MathKit).

## Adding a lab

1. Make `labs/<name>/` with `lab.json`, `lab.html` and `lab.js`. The top of
   [`tools/pages/site.mjs`](../tools/pages/site.mjs) says what goes in each. Its picture goes on the branch
   `assets-only`, as a still of 640 by 400, `media/labs/<name>.webp`, and a silent clip that starts with it and
   loops, `media/labs/<name>.mp4`. `media/labs/record.mjs` there draws both with the lab's own code. The number of
   the new commit goes in `assets-only.lock`.
2. Add its title, area, level, tags and related labs under `labs` in [`kit.json`](../kit.json). Its `area` is one of `areas` there.
   With the first lab, take `soon` out and let `can` and `use` say what the kit can do now.
3. A large lab takes its panel, looks and canvas from [`js/lab-panel/`](../js/lab-panel/README.md), so that the labs of all kits work alike.
4. Run `npm test`. It fails for a lab without an entry, an entry without a lab, or a missing file.

The front page, the page around the lab, its links to the documentation and to Lean, and the related labs are built
from these.

## Changes and records

- `main` is Tony's. Work on a branch such as `claude/<topic>-<yyyy-mm-dd>` or `codex/<topic>` and open a pull
  request. He says when it is merged. Keep changes focused and ask before hard-to-reverse choices.
- Write in British English. Lasting documentation goes in the README or `docs/`. Call an interactive page a lab.
- What CMKit says about itself is in [`kit.json`](../kit.json), and in no other place. Its own pages are made from it, and so is the
  [page of all kits](https://tonyxtyan.github.io/PhysicsKits/), which leads to CMKit's code until the address of
  its site is in `kits.json` on `labs-shared`. PhysicsKits and the kits take that.
- Pages: every change of `main` goes online at <https://tonyxtyan.github.io/CMKit/>, through `.github/workflows/pages.yml`. Its look is shared by all the kits and kept on the branch `labs-shared` of
  [TonyXTYan.github.io](https://github.com/TonyXTYan/TonyXTYan.github.io). `tools/pages/` is a copy of it at one commit.
  Change it there, then run `node tools/pages/take.mjs CHECKOUT COMMIT`. Don't copy the pages of a sibling kit.
- Pictures, video and other large files go on the detached branch `assets-only`, which is never merged into `main`.
  `assets-only.lock` names the commit that the site and the page of all kits take. Only add commits to that branch.
  `tools/site.mjs` and its tests fetch the pictures into `labs/`, where git ignores them.
- Start with the index, `.ai/memory/MEMORY.md`, and open only what the task needs. Open questions stay in
  `.ai/memory/project_<topic>.md`. When Tony asks for or accepts a decision, record it with its reason in
  `.ai/memory/results/<yyyy-mm-dd>-<topic>.md`, with `date` and `status: settled` in the front matter, and
  add its line to the index.
- Move a superseded decision to `.ai/memory/deprecated/` with a dated note that links the replacement and
  says why. Never delete one. Session notes worth keeping go in `.ai/sessions/<yyyy-mm-dd>-<tool>-<topic>/`.
- Everything here is public. Keep private project names, local paths, credentials and unpublished data out
  of files, commits and pull requests.
