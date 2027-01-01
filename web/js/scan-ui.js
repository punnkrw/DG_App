// The document check after taking a photo: shows the cropped page first; the driver uses it, turns it, drags
// the corners, or takes the photo again. No page found: it starts at the corners.

const SCAN_SOURCE_EDGE = 3000; // working copy, so a 12 MP photo does not fill a small phone's memory
let scan = null; // the document being checked

// Returns { blob, original } (original only when something was cut off), or null when the driver leaves.
async function scanDocument(file, field, onRetake) {
  const { maxEdge, quality } = photoSpec(field);
  const source = await photoCanvas(file, (w, h) => ({ x: 0, y: 0, w, h, ...fitSize(w, h, SCAN_SOURCE_EDGE) }));
  const small = drawCanvas(source, { x: 0, y: 0, w: source.width, h: source.height, ...fitSize(source.width, source.height, SCAN_EDGE) });
  const found = findPage(small.getContext('2d').getImageData(0, 0, small.width, small.height));
  const scale = source.width / small.width;
  freeCanvas(small);

  const dialog = document.getElementById('scan');
  const w = source.width, h = source.height;
  const start = found ? found.quad.map(p => ({ x: p.x * scale, y: p.y * scale })) : inset(w, h);
  scan = { source, maxEdge, quad: found && found.full ? fullQuad(w, h) : start, page: null, turns: 0 };
  dialog.returnValue = '';
  dialog.showModal();
  if (found) showPage();
  else showCorners('หาขอบกระดาษไม่เจอ ลากมุมทั้ง 4 ให้ตรงกับกระดาษ');

  const choice = await new Promise(resolve => {
    dialog.onclose = () => resolve(dialog.returnValue);
    dialog.onclick = e => {
      const act = e.target.closest('[data-scan]');
      if (!act) return;
      if (act.dataset.scan === 'corners') showCorners('ลากมุมทั้ง 4 ให้ตรงกับกระดาษ');
      else if (act.dataset.scan === 'page') showPage();
      else if (act.dataset.scan === 'rotate') rotatePage();
      else dialog.close(act.dataset.scan);
      // Opening the camera must happen inside the tap itself.
      if (act.dataset.scan === 'retake') onRetake();
    };
  });
  const { page, quad } = scan;
  scan = null;
  try {
    if (choice !== 'use') return null;
    const blob = await canvasJpeg(page, quality);
    if (isWhole(quad, w, h)) return { blob, original: null };
    const whole = drawCanvas(source, { x: 0, y: 0, w, h, ...fitSize(w, h, maxEdge) });
    const original = await canvasJpeg(whole, quality);
    freeCanvas(whole);
    return { blob, original };
  } finally {
    document.getElementById('scan-stage').replaceChildren();
    freeCanvas(source);
    if (page) freeCanvas(page);
  }
}

function closeScan() {
  if (scan) document.getElementById('scan').close('');
}

function inset(w, h) {
  return fullQuad(w, h).map(p => ({ x: w * 0.1 + p.x * 0.8, y: h * 0.1 + p.y * 0.8 }));
}

function isWhole(q, w, h) {
  return fullQuad(w, h).every((p, i) => Math.hypot(p.x - q[i].x, p.y - q[i].y) < 2);
}

function scanView(text, buttons, ...content) {
  document.getElementById('scan-text').textContent = text;
  document.getElementById('scan-stage').replaceChildren(...content);
  document.getElementById('scan-actions').innerHTML = `<button class="btn btn-tonal" data-scan="retake">${icon('photo_camera', 'sm')}ถ่ายใหม่</button>${buttons}`;
}

function showPage() {
  const { source, quad, maxEdge } = scan;
  const { width, height } = isWhole(quad, source.width, source.height) ? fitSize(source.width, source.height, maxEdge) : pageSize(quad, maxEdge);
  if (scan.page) freeCanvas(scan.page);
  const page = scan.page = document.createElement('canvas');
  Object.assign(page, { width, height });
  const ctx = page.getContext('2d');
  const out = ctx.createImageData(width, height);
  straighten(source.getContext('2d').getImageData(0, 0, source.width, source.height), quad, out.data, width, height);
  ctx.putImageData(out, 0, 0);
  for (let i = 0; i < scan.turns; i++) turnPage(); // kept after the corners are changed
  drawPage();
}

function rotatePage() {
  scan.turns = (scan.turns + 1) % 4;
  turnPage();
  drawPage();
  document.querySelector('[data-scan="rotate"]').focus();
}

// Turns the page a quarter clockwise.
function turnPage() {
  const from = scan.page;
  const to = scan.page = document.createElement('canvas');
  Object.assign(to, { width: from.height, height: from.width });
  const ctx = to.getContext('2d');
  ctx.translate(to.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(from, 0, 0);
  freeCanvas(from);
}

function drawPage() {
  scanView('ตรวจว่าเห็นกระดาษครบทั้งแผ่นและอ่านออก',
    `<button class="btn btn-tonal" data-scan="corners">${icon('crop_free', 'sm')}แก้มุม</button>
     <button class="btn btn-tonal" data-scan="rotate">${icon('rotate_right', 'sm')}หมุน</button>
     <button class="btn btn-confirm" data-scan="use">${icon('check', 'sm')}ใช้รูปนี้</button>`, scan.page);
}

function showCorners(text) {
  const { source, quad } = scan;
  const frame = document.createElement('div');
  frame.className = 'scan-frame';
  frame.innerHTML = `<svg viewBox="0 0 ${source.width} ${source.height}" aria-hidden="true"><polygon/></svg>
    ${['ซ้ายบน', 'ขวาบน', 'ขวาล่าง', 'ซ้ายล่าง'].map(n => `<span class="corner" role="img" aria-label="มุม${n}"></span>`).join('')}`;
  frame.prepend(source);
  scanView(text, `<button class="btn btn-confirm" data-scan="page">${icon('crop', 'sm')}ดูผล</button>`, frame);
  const corners = [...frame.querySelectorAll('.corner')];
  const draw = () => {
    frame.querySelector('polygon').setAttribute('points', quad.map(p => `${p.x},${p.y}`).join(' '));
    corners.forEach((el, i) => {
      el.style.left = `${quad[i].x / source.width * 100}%`;
      el.style.top = `${quad[i].y / source.height * 100}%`;
    });
    document.querySelector('[data-scan="page"]').disabled = !isConvex(quad);
  };
  corners.forEach((el, i) => {
    let last = null;
    el.onpointerdown = e => { el.setPointerCapture(e.pointerId); last = e; };
    // Moves by as much as the finger moves, so the finger need not cover the corner.
    el.onpointermove = e => {
      if (!last) return;
      const scale = source.width / source.getBoundingClientRect().width;
      quad[i] = { x: clamp(quad[i].x + (e.clientX - last.clientX) * scale, 0, source.width - 1),
        y: clamp(quad[i].y + (e.clientY - last.clientY) * scale, 0, source.height - 1) };
      last = e;
      draw();
    };
    el.onpointerup = el.onpointercancel = () => { last = null; };
  });
  draw();
}
