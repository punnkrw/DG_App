const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');

const { findPage, straighten, pageSize, isConvex } = loadGas(['../web/js/scan.js']);
const plain = v => JSON.parse(JSON.stringify(v));

// A drawn photo: colour(x, y) returns [r, g, b].
function photo(width, height, colour) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([...colour(i % width, Math.floor(i / width)), 255], i * 4);
  return { data, width, height };
}
const WOOD = [70, 50, 40], ENVELOPE = [190, 130, 60], PAPER = [215, 215, 222], INK = [40, 40, 50];

// Paper turned by an angle on an envelope that shows all around it, with lines of text.
function table(deg) {
  const a = deg * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
  const image = photo(360, 480, (x, y) => {
    const u = (x - 180) * cos + (y - 240) * sin, v = -(x - 180) * sin + (y - 240) * cos;
    if (Math.abs(u) > 118 || Math.abs(v) > 162) return WOOD;
    if (Math.abs(u) > 105 || Math.abs(v) > 148) return ENVELOPE;
    return Math.abs(u) < 90 && Math.abs(v) < 130 && Math.round(v) % 12 === 0 ? INK : PAPER;
  });
  const corners = [[-105, -148], [105, -148], [105, 148], [-105, 148]].map(([u, v]) => ({ x: 180 + u * cos - v * sin, y: 240 + u * sin + v * cos }));
  return { image, corners };
}

test('finds the paper, not the envelope under it, also when tilted', () => {
  [0, 8, -20].forEach(deg => {
    const { image, corners } = table(deg);
    const r = findPage(image);
    assert.ok(r && !r.full, 'angle ' + deg);
    r.quad.forEach((p, i) => assert.ok(Math.hypot(p.x - corners[i].x, p.y - corners[i].y) < 4, 'angle ' + deg + ' corner ' + i));
  });
});

test('a page that already fills the photo is left whole', () => {
  const r = findPage(photo(300, 420, (x, y) => (x > 30 && x < 270 && y > 30 && y % 14 === 0 ? INK : PAPER)));
  assert.equal(r.full, true);
  assert.deepEqual(plain(r.quad[2]), { x: 299, y: 419 });
});

test('no clear sheet gives null, so the driver sets the corners', () => {
  assert.equal(findPage(photo(200, 200, () => WOOD)), null);
  assert.equal(findPage(photo(200, 200, (x, y) => (Math.hypot(x - 100, y - 100) < 60 ? PAPER : WOOD))), null);
  assert.equal(findPage(photo(200, 200, (x, y) => (x < 20 && y < 20 ? PAPER : WOOD))), null);
});

test('straighten puts each corner of the quad in its corner of the result', () => {
  const { image, corners } = table(20);
  const out = new Uint8ClampedArray(210 * 296 * 4);
  straighten(image, corners, out, 210, 296);
  const at = (x, y) => [...out.slice((y * 210 + x) * 4, (y * 210 + x) * 4 + 3)];
  [[4, 4], [205, 4], [205, 291], [4, 291]].forEach(([x, y]) => assert.ok(Math.min(...at(x, y)) > 190));
  const dark = x => Math.min(...[146, 147, 148, 149, 150].map(y => at(x, y)[0]));
  assert.ok(dark(105) < 150); // the text line through the middle stays level
  assert.ok(dark(30) < 150 && dark(180) < 150);
});

test('page size: near A4 becomes A4, slips keep their shape, nothing is enlarged', () => {
  const rect = (w, h) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  assert.deepEqual(plain(pageSize(rect(1000, 1380), 2400)), { width: 976, height: 1380 });
  assert.deepEqual(plain(pageSize(rect(300, 1100), 2400)), { width: 300, height: 1100 });
  assert.deepEqual(plain(pageSize(rect(4800, 2400), 2400)), { width: 2400, height: 1200 });
  assert.equal(isConvex(rect(10, 10)), true);
  assert.equal(isConvex([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 10 }]), false);
});
