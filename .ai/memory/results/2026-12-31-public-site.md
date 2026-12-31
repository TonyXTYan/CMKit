---
date: 2026-12-31
status: settled
---

# Public site

The labs of CMKit are online at <https://tonyxtyan.github.io/CMKit/>, as Tony decided when he merged this. That ends the wait in
[Pages before the first lab](2026-12-29-pages.md).

- `.github/workflows/pages.yml` builds the site with `tools/site.mjs` and publishes it after every change of `main`. So a merge
  is also what puts a lab online.
- It checks the pages before it builds them, and afterwards that the new front page is the one online. The other tests run on the
  pull request, which needs them.
- The row of kits at the bottom of every kit's pages leads to CMKit's code until `kits.json` on `labs-shared` has the address of this site.
