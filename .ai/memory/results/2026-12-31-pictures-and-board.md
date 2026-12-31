---
date: 2026-12-31
status: settled
---

# Pictures away from `main`, and a grey board

Tony asked for both.

- **Pictures are on `assets-only`, never on a branch of code.** The labs' two were on `main` until now. `media/labs/<name>.webp`
  is a lab's picture, `assets-only.lock` names the commit, and `kit.json` says so to the page of all kits. `tools/site.mjs` puts
  each where the shared pages look for it, and git ignores it there. A test fails if a picture or film is committed.
- **The mechanics sandbox's picture is Everything moves everything**, in the look Chalk and paper, dark.
- **The board of Chalk and paper is dark grey**, `#25272a`, in place of green. Black was open too. Grey keeps the specks of
  chalk, the grid and the shade of a body visible, and every colour has more contrast on it than on the green.
- **The ripples of the water run in steps of one length**, whatever the frames do. In steps as long as each frame, uneven frames
  fed the shortest waves, and the surface turned to teeth. Only the drawing had this: the water in the sums is flat.
- **The labs' cards move, as in the other kits**, because Tony asked. A clip starts with the still that lies under it, plays only
  while it is on the screen, and stops at a button. `media/labs/record.mjs` on `assets-only` draws both with the lab's own code. The
  shared page of a kit without a builder of its own has no place for clips yet, so `tools/site.mjs` puts them in. When it has one,
  that part and `tools/cards.js` can go.
