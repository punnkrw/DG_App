// Finds a sheet of paper in a photo and straightens it. Works on plain pixel arrays ({ data, width, height },
// RGBA like ImageData), so tests can run it in Node. A quad is 4 points { x, y }: top left, top right,
// bottom right, bottom left.

const SCAN_EDGE = 480; // detection runs on a small copy: fast on phones, and text blurs away

// Returns { quad, full }, or null when no sheet is clear enough. full: the page already fills the photo.
// Coordinates are those of the image passed in.
function findPage(image) {
  const { width: w, height: h } = image;
  const grey = blur(paperness(image), w, h, 2);
  const mask = largestRegion(grey, w, h, otsu(grey));
  if (!mask) return null;
  const hull = convexHull(outline(mask, w, h));
  const rough = hull.length >= 4 && largestQuad(hull);
  if (!rough) return null;
  const quad = orderQuad(refineQuad(rough, mask, w, h) || rough);

  const area = quadArea(quad);
  if (area > 0.93 * w * h) return { quad: fullQuad(w, h), full: true };
  const filled = mask.reduce((n, v) => n + v, 0) / area;
  if (area < 0.06 * w * h || filled < 0.95 || filled > 1.025 || !squarish(quad)) return null;
  return { quad: quad.map(p => ({ x: clamp(p.x, 0, w - 1), y: clamp(p.y, 0, h - 1) })), full: false };
}

function fullQuad(w, h) {
  return [{ x: 0, y: 0 }, { x: w - 1, y: 0 }, { x: w - 1, y: h - 1 }, { x: 0, y: h - 1 }];
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// The darkest colour channel. White and grey paper stay bright; a brown envelope, wood or a blue table turns dark.
function paperness({ data, width, height }) {
  const out = new Float32Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  return out;
}

// Box blur, run along rows and then columns.
function blur(src, w, h, r) {
  const pass = (from, stride, step, lines, len) => {
    const to = new Float32Array(from.length);
    for (let l = 0; l < lines; l++) {
      const at = k => from[l * stride + clamp(k, 0, len - 1) * step];
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += at(k);
      for (let k = 0; k < len; k++) {
        to[l * stride + k * step] = sum / (2 * r + 1);
        sum += at(k + r + 1) - at(k - r);
      }
    }
    return to;
  };
  return pass(pass(src, w, 1, h, w), 1, w, w, h);
}

// The threshold that best splits the values into a dark and a bright group.
function otsu(values) {
  const hist = new Array(256).fill(0);
  let total = 0;
  values.forEach(v => { hist[Math.round(v)]++; total += Math.round(v); });
  let best = -1, cut = 128, n0 = 0, sum0 = 0;
  for (let t = 0; t < 255; t++) {
    n0 += hist[t];
    sum0 += t * hist[t];
    const n1 = values.length - n0;
    if (!n0 || !n1) continue;
    const between = n0 * n1 * (sum0 / n0 - (total - sum0) / n1) ** 2;
    if (between > best) { best = between; cut = t; }
  }
  return cut;
}

// Mask of the largest bright region with its holes (text, stamps, tables) filled in.
function largestRegion(grey, w, h, cut) {
  const label = new Int32Array(w * h);
  const stack = [];
  const flood = (start, id, inside) => {
    let n = 0;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop(), x = i % w;
      n++;
      const visit = j => { if (!label[j] && inside(j)) { label[j] = id; stack.push(j); } };
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < w * (h - 1)) visit(i + w);
    }
    return n;
  };
  let best = 0, bestId = 0, id = 0;
  for (let i = 0; i < label.length; i++) {
    if (label[i] || grey[i] <= cut) continue;
    const n = flood(i, ++id, j => grey[j] > cut);
    if (n > best) { best = n; bestId = id; }
  }
  if (!bestId) return null;
  // Whatever the photo's edge can reach without crossing the region is outside; the rest is the page.
  const page = label.map(v => (v === bestId ? 1 : 0));
  label.set(page);
  for (let x = 0; x < w; x++) [x, x + w * (h - 1)].forEach(i => { if (!label[i]) flood(i, 2, () => true); });
  for (let y = 0; y < h; y++) [y * w, y * w + w - 1].forEach(i => { if (!label[i]) flood(i, 2, () => true); });
  return Uint8Array.from(label, v => (v === 2 ? 0 : 1));
}

// First and last page pixel of every row and column.
function outline(mask, w, h) {
  const points = [];
  for (let y = 0; y < h; y++) {
    const row = mask.subarray(y * w, y * w + w);
    const a = row.indexOf(1);
    if (a >= 0) points.push({ x: a, y }, { x: row.lastIndexOf(1), y });
  }
  for (let x = 0; x < w; x++) {
    let a = 0, b = h - 1;
    while (a < h && !mask[a * w + x]) a++;
    if (a === h) continue;
    while (!mask[b * w + x]) b--;
    points.push({ x, y: a }, { x, y: b });
  }
  return points;
}

function cross(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function convexHull(points) {
  const p = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  const half = list => {
    const out = [];
    list.forEach(q => {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    });
    return out.slice(0, -1);
  };
  return half(p).concat(half(p.reverse()));
}

// The largest quad with corners on the hull: for each diagonal, the farthest point on either side.
function largestQuad(hull) {
  const n = hull.length;
  let best = 0, quad = null;
  for (let i = 0; i < n; i++) {
    for (let k = i + 2; k < n; k++) {
      let a = 0, b = 0, pa, pb;
      for (let j = 0; j < n; j++) {
        const c = cross(hull[i], hull[k], hull[j]);
        if (c > a) { a = c; pa = hull[j]; }
        if (-c > b) { b = -c; pb = hull[j]; }
      }
      if (pa && pb && a + b > best) { best = a + b; quad = [hull[i], pb, hull[k], pa]; }
    }
  }
  return quad;
}

// Fits a line to the page edge along each side and intersects them, so a curled or covered corner
// does not bend the result. Returns null when the lines give no sensible quad.
function refineQuad(quad, mask, w, h) {
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[Math.round(y) * w + Math.round(x)] === 1;
  const reach = Math.max(w, h) * 0.05;
  const lines = quad.map((a, i) => {
    const b = quad[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len; // unit normal
    const centre = { x: (quad[0].x + quad[2].x) / 2, y: (quad[0].y + quad[2].y) / 2 };
    const out = (centre.x - a.x) * nx + (centre.y - a.y) * ny > 0 ? -1 : 1;
    const points = [];
    for (let s = 0.08; s <= 0.92; s += 0.01) {
      const px = a.x + (b.x - a.x) * s, py = a.y + (b.y - a.y) * s;
      // Walk inwards from outside until the page starts.
      for (let d = reach; d >= -reach; d -= 0.5) {
        const x = px + nx * out * d, y = py + ny * out * d;
        if (inside(clamp(x, 0, w - 1), clamp(y, 0, h - 1)) && inside(x, y)) { points.push({ x, y }); break; }
      }
    }
    return fitLine(points);
  });
  if (lines.some(l => !l)) return null;
  const corners = lines.map((l, i) => intersect(lines[(i + 3) % 4], l));
  const limit = Math.max(w, h) * 0.12;
  return corners.every((c, i) => c && Math.hypot(c.x - quad[i].x, c.y - quad[i].y) < limit) ? corners : null;
}

// Least squares line through points { x, y }, fitted again twice without the worst points.
function fitLine(points) {
  let use = points, line = null;
  for (let round = 0; round < 3; round++) {
    if (use.length < 12) return line;
    const mx = use.reduce((s, p) => s + p.x, 0) / use.length;
    const my = use.reduce((s, p) => s + p.y, 0) / use.length;
    let xx = 0, xy = 0, yy = 0;
    use.forEach(p => { xx += (p.x - mx) ** 2; xy += (p.x - mx) * (p.y - my); yy += (p.y - my) ** 2; });
    const angle = Math.atan2(2 * xy, xx - yy) / 2;
    const fit = line = { x: mx, y: my, dx: Math.cos(angle), dy: Math.sin(angle) };
    const off = p => Math.abs((p.x - fit.x) * fit.dy - (p.y - fit.y) * fit.dx);
    const sorted = points.map(off).sort((a, b) => a - b);
    const cut = Math.max(1, sorted[Math.floor(sorted.length * 0.7)]);
    use = points.filter(p => off(p) <= cut);
  }
  return line;
}

function intersect(a, b) {
  const d = a.dx * b.dy - a.dy * b.dx;
  if (Math.abs(d) < 0.2) return null; // nearly parallel
  const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / d;
  return { x: a.x + a.dx * t, y: a.y + a.dy * t };
}

// Clockwise on screen, starting at the corner nearest the top left.
function orderQuad(quad) {
  const cx = quad.reduce((s, p) => s + p.x, 0) / 4, cy = quad.reduce((s, p) => s + p.y, 0) / 4;
  const q = quad.slice().sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  const first = q.reduce((m, p, i) => (p.x + p.y < q[m].x + q[m].y ? i : m), 0);
  return q.slice(first).concat(q.slice(0, first));
}

function quadArea(q) {
  return Math.abs(q.reduce((s, p, i) => s + p.x * q[(i + 1) % 4].y - q[(i + 1) % 4].x * p.y, 0)) / 2;
}

// Every corner within 30 degrees of a right angle.
function squarish(q) {
  return q.every((p, i) => {
    const a = q[(i + 3) % 4], b = q[(i + 1) % 4];
    const cos = ((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) /
      (Math.hypot(a.x - p.x, a.y - p.y) * Math.hypot(b.x - p.x, b.y - p.y));
    return Math.abs(cos) < 0.5;
  });
}

function isConvex(q) {
  return q.every((p, i) => cross(p, q[(i + 1) % 4], q[(i + 2) % 4]) > 0);
}

// Size of the straightened page: its longest sides in the photo, at most maxEdge. Close to A4 becomes exactly A4;
// slips and half pages keep their own shape.
function pageSize(q, maxEdge) {
  const side = (a, b) => Math.hypot(q[a].x - q[b].x, q[a].y - q[b].y);
  let w = Math.max(side(0, 1), side(3, 2)), h = Math.max(side(0, 3), side(1, 2));
  const long = Math.max(w, h), ratio = long / Math.min(w, h);
  if (Math.abs(ratio / Math.SQRT2 - 1) < 0.08) {
    if (h > w) w = h / Math.SQRT2;
    else h = w / Math.SQRT2;
  }
  const scale = Math.min(1, maxEdge / long);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

// Fills out (RGBA pixels, width x height) with the part of image inside the quad, seen straight from above.
function straighten(image, q, out, width, height) {
  // Projective map from the unit square to the quad.
  const [a, b, c, d] = q;
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const x1 = b.x - c.x, x2 = d.x - c.x, y1 = b.y - c.y, y2 = d.y - c.y;
  const det = x1 * y2 - x2 * y1;
  const g = (sx * y2 - x2 * sy) / det, k = (x1 * sy - sx * y1) / det;
  const ax = b.x - a.x + g * b.x, bx = d.x - a.x + k * d.x;
  const ay = b.y - a.y + g * b.y, by = d.y - a.y + k * d.y;
  const { data, width: w, height: h } = image;
  let o = 0;
  for (let j = 0; j < height; j++) {
    const v = (j + 0.5) / height;
    for (let i = 0; i < width; i++) {
      const u = (i + 0.5) / width, z = g * u + k * v + 1;
      const x = Math.max(0, Math.min(w - 1.001, (ax * u + bx * v + a.x) / z));
      const y = Math.max(0, Math.min(h - 1.001, (ay * u + by * v + a.y) / z));
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
      const p = (y0 * w + x0) * 4, r = p + w * 4;
      for (let n = 0; n < 3; n++) {
        const top = data[p + n] + (data[p + 4 + n] - data[p + n]) * fx;
        const low = data[r + n] + (data[r + 4 + n] - data[r + n]) * fx;
        out[o + n] = top + (low - top) * fy + 0.5;
      }
      out[o + 3] = 255;
      o += 4;
    }
  }
}
