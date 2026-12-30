// Colour constraints in input order. No two members of a colour write
// to the same body. Each body's used colours below its first gap form a
// contiguous prefix, which also keeps large star graphs linear to build.
export function colourConstraints(indices, count) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 0xffffffff || !Array.isArray(indices)) {
    throw new RangeError('Expected a constraint list and a positive body count');
  }
  const colours = [], used = new Map();
  for (let i = 0; i < indices.length; i++) {
    const ids = indices[i];
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) {
      throw new RangeError('Each constraint needs distinct body indices');
    }
    let colour = 0;
    for (const id of ids) {
      if (!Number.isInteger(id) || id < 0 || id >= count) throw new RangeError('Invalid body index');
      if (!used.has(id)) used.set(id, { first: 0 });
      colour = Math.max(colour,used.get(id).first);
    }
    while (ids.some(id => used.get(id).later?.has(colour))) colour++;
    for (const id of ids) {
      const body = used.get(id);
      if (colour === body.first) {
        body.first++;
        while (body.later?.delete(body.first)) body.first++;
      } else {
        (body.later ??= new Set()).add(colour);
      }
    }
    (colours[colour] ??= []).push(i);
  }
  return colours;
}
