import test from 'node:test';
import assert from 'node:assert/strict';
import { colourConstraints } from '../js/gpu-colour.js';

test('constraint colours match first-fit ordering and separate all writes to shared bodies', () => {
  let seed = 311;
  const next = () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0);
  const count = 137;
  const rows = Array.from({ length:1300 }, (_,i) => {
    const ids = new Set();
    while (ids.size < (i%4)+1) ids.add(next()%count);
    return [...ids];
  });
  const expected = [], occupied = [];
  for (const [i,row] of rows.entries()) {
    let group = 0;
    while (occupied[group] && row.some(id => occupied[group].has(id))) group++;
    (expected[group] ??= []).push(i);
    const used = occupied[group] ??= new Set();
    for (const id of row) used.add(id);
  }
  assert.deepEqual(colourConstraints(rows,count),expected);
  const chain = Array.from({ length:4096 },(_,i) => [i,i+1]);
  assert.deepEqual(colourConstraints(chain,4097).map(row => row.length),[2048,2048]);
  const star = chain.map(([,id]) => [0,id]);
  assert.equal(colourConstraints(star,4097).length,4096);
});

test('colouring rejects malformed constraints and accepts isolated bodies', () => {
  for (const row of [[],[-1],[0,0],[3],[null],[0.5],null]) {
    assert.throws(() => colourConstraints([row],3),RangeError);
  }
  assert.throws(() => colourConstraints([],0),RangeError);
  assert.deepEqual(colourConstraints([],4),[]);
});
