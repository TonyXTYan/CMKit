// Builds the site into OUT:
//
//     node tools/site.mjs OUT
//
// tools/pages/ has the pages that the kits share, and tools/pages/site.mjs says what a lab's folder in labs/ holds. The labs'
// pictures and the film beside the name are on the branch assets-only, at the commit in assets-only.lock. The film is
// temporary, until CMKit has one of its own.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { take } from './pages/assets.mjs';
import { labsOf, write as build } from './pages/site.mjs';

export const KIT = 'CMKit';
export const root = fileURLToPath(new URL('../', import.meta.url));
const REPO = `https://github.com/TonyXTYan/${KIT}`;
const CODE = `${REPO}/blob/main/`;
const FILM = {
  film: 'media/intro-960.mp4',
  still: 'media/intro-960.webp',
  label: 'Five double pendulums that start two hundredths of a degree apart, without sound. They swing as one for four seconds, and then each goes its own way.',
};

/** Puts the picture of each lab where the pages look for it, labs/<name>/picture.webp, which git ignores. A clone needs the network for it once. */
export const pictures = () => take({ root, out: root, files: labsOf(KIT, root).map(name => [`media/labs/${name}.webp`, `labs/${name}/picture.webp`]) });

export function write(out, { films = true } = {}) {
  pictures();
  const names = build({ kit: KIT, root, out, film: FILM, code: CODE, links: [[`${REPO}/tree/main/docs`, 'Documentation'], [REPO, 'Code']] });
  if (films) take({ root, out, files: [[FILM.film], [FILM.still]] });
  return names;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('usage: node tools/site.mjs OUT');
  const names = write(resolve(process.argv[2]));
  console.log(`${KIT}: ${names.length ? `${names.length} lab${names.length > 1 ? 's' : ''}` : 'no labs yet'}, written to ${process.argv[2]}`);
}
