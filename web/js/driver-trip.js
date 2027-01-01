// The trip page: take photos, upload up to 3 at a time, retry, and confirm the current step.

const MAX_UPLOADS = 3;

// Photos taken on this phone, by 'tripId field': { state: 'busy' | 'failed' | 'done', url, blob, version, error }.
// A cropped document also has original: the whole photo, kept in OneDrive only.
// They live outside the page HTML, so moving between tabs does not stop or lose an upload.
const shots = {};
const queue = [];
let running = 0;
let shooting = null; // { tripId, field } waiting for the camera

// What to show for one field: this phone's photo, unless the server already has a newer version.
function photoOf(t, field) {
  const saved = t.photos.find(p => p.field === field);
  const shot = shots[t.tripId + ' ' + field];
  if (!shot || (shot.state === 'done' && saved && saved.version > shot.version)) {
    return { has: !!saved, version: saved ? saved.version : 0, url: saved && saved.thumbUrl, state: '' };
  }
  const version = shot.version || (saved ? saved.version : 0);
  return { has: version > 0, version, url: shot.url, state: shot.state, error: shot.error };
}

// Required fields, every field with a photo, and the first empty optional one of each kind (documents, returned
// goods): a new slot appears after each photo.
function shownFields(t, step) {
  const used = f => { const p = photoOf(t, f.field); return p.has || !!p.state; };
  const kind = f => f.field.replace(/_\d+$/, '');
  const isNext = f => f === step.fields.find(x => !x.required && !used(x) && kind(x) === kind(f));
  return step.fields.filter(f => f.required || used(f) || isNext(f));
}

function photoHTML(t, f) {
  const p = photoOf(t, f.field);
  const pic = p.url ? `<img src="${esc(p.url)}" alt="">`
    : icon(p.has ? 'image' : f.field.includes('_Doc_') ? 'description' : 'photo_camera');
  const note = p.state === 'busy' ? 'กำลังอัปโหลด…' : p.state === 'failed' ? `<span class="error">${esc(p.error)}</span>`
    : p.version > 1 ? `แก้ไขครั้งที่ ${p.version - 1}` : p.has ? 'อัปโหลดแล้ว' : f.required ? 'บังคับ' : 'ไม่บังคับ';
  return `<div class="tile"><button class="ph ${p.state || (p.has ? 'done' : '')}" data-shoot="${f.field}" ${p.state === 'busy' ? 'disabled' : ''}
      aria-label="${p.has || p.state ? 'เปลี่ยนรูป' : 'ถ่าย'}${f.label}">${pic}${p.has && !p.state || p.state === 'done' ? icon('check', 'sm tick') : ''}</button>
    <span><b>${f.label}</b><br><span class="muted">${note}</span></span>
    ${p.state === 'failed' ? `<button class="btn btn-tonal" data-retry="${f.field}">${icon('refresh', 'sm')}ลองใหม่</button>` : ''}</div>`;
}

function submitHTML(t, step) {
  const photos = step.fields.map(f => ({ f, p: photoOf(t, f.field) }));
  const busy = photos.filter(x => x.p.state === 'busy').length;
  const failed = photos.filter(x => x.p.state === 'failed').length;
  const missing = photos.filter(x => x.f.required && !x.p.has).length;
  const text = busy ? `กำลังอัปโหลด ${busy} รูป` : failed ? `มีรูปอัปโหลดไม่สำเร็จ ${failed} รูป`
    : missing ? `เหลือรูปบังคับอีก ${missing} รูป` : 'รูปบังคับครบแล้ว ลูกค้าจะเห็นขั้นนี้หลังกดยืนยัน';
  return `<p class="body-m">${text}</p>
    <button class="btn btn-confirm btn-wide" data-submit="${step.step}" ${busy || failed || missing || t.sending ? 'disabled' : ''}>${
      t.sending ? 'กำลังส่ง…' : `${icon('send', 'sm')}ยืนยันส่ง ขั้น ${step.step}`}</button>`;
}

function tripHTML(t) {
  const next = sentSteps(t.status) + 1;
  const current = STEPS[next - 1];
  const wanted = current && current.fields.find(f => f.required && !photoOf(t, f.field).has && !photoOf(t, f.field).state);
  return `<button class="back" data-back>${icon('arrow_back')}กลับ</button>
    <div class="trips"><div class="card"><div class="row-wrap"><span class="chip chip-round">รอบ ${t.round}</span>${statusChip(t.status)}</div>
      <div class="meta body-m">${tripFacts(t)}</div></div>
    ${STEPS.map(s => {
      const sent = t.steps.find(x => x.step === s.step);
      const state = s.step < next ? 'done' : s === current ? 'cur' : '';
      const sub = state === 'done' ? `ส่งแล้ว${sent ? ` ${sent.submittedAt.slice(11, 16)} น.` : ''} · แตะรูปเพื่อเปลี่ยน เวลาไม่เปลี่ยน`
        : state ? 'ขั้นถัดไป' : `ส่งขั้น ${s.step - 1} ก่อน`;
      return `<section class="card ${state}"><div class="step-h"><span class="step-n">${state === 'done' ? icon('check') : s.step}</span>
          <div><h2 class="title-m">ขั้น ${s.step} · ${s.name}</h2><p class="body-m muted">${sub}</p></div></div>
        ${state ? `<div class="tiles">${shownFields(t, s).map(f => photoHTML(t, f)).join('')}</div>` : ''}
        ${state === 'cur' ? submitHTML(t, s) : ''}</section>`;
    }).join('')}</div>
    ${wanted ? `<button class="btn btn-confirm fab" data-shoot="${wanted.field}">${icon('photo_camera')}ถ่าย${wanted.label}</button>` : ''}`;
}

// Redraws only when this trip is the page on screen.
function drawTrip(tripId) {
  const t = home.data['trip:' + tripId];
  if (t && history.state && history.state.tripId === tripId) view.innerHTML = tripHTML(t);
}

/* ---------- photos ---------- */

function shoot(tripId, field) {
  shooting = { tripId, field };
  const input = document.getElementById('camera');
  input.value = ''; // so the same file can be chosen again
  input.click();
}

async function onCamera(e) {
  const file = e.target.files[0];
  if (!file || !shooting) return;
  const { tripId, field } = shooting;
  const key = tripId + ' ' + field;
  const before = shots[key];
  const shot = shots[key] = { state: 'busy', tripId, field, version: before && before.version };
  drawTrip(tripId);
  const undo = () => {
    if (before) shots[key] = before;
    else delete shots[key];
    drawTrip(tripId);
  };
  try {
    const photo = field.includes('_Doc_') ? await scanDocument(file, field, () => shoot(tripId, field))
      : { blob: await shrinkPhoto(file, field) };
    if (!photo) return undo();
    Object.assign(shot, photo);
  } catch (err) {
    undo();
    snack(err.message);
    return;
  }
  if (before) URL.revokeObjectURL(before.url);
  shot.url = URL.createObjectURL(shot.blob);
  enqueue(shot);
}

function enqueue(shot) {
  shot.state = 'busy';
  queue.push(shot);
  drawTrip(shot.tripId);
  pump();
}

function pump() {
  while (running < MAX_UPLOADS && queue.length) {
    running++;
    upload(queue.shift()).finally(() => { running--; pump(); });
  }
}

async function upload(shot) {
  try {
    const dataBase64 = await blobToBase64(shot.blob);
    const originalBase64 = shot.original ? await blobToBase64(shot.original) : undefined;
    const res = await api('photo.upload', { tripId: shot.tripId, field: shot.field, dataBase64, originalBase64 });
    Object.assign(shot, { state: 'done', version: res.version, blob: null, original: null });
  } catch (err) {
    // The photo stays in memory for "try again".
    Object.assign(shot, { state: 'failed', error: err.message });
  }
  drawTrip(shot.tripId);
}

/* ---------- confirm a step ---------- */

function askSubmit(tripId, step) {
  const dialog = document.getElementById('confirm');
  document.getElementById('confirm-text').textContent = `ขั้น ${step} · ${STEPS[step - 1].name}`;
  dialog.returnValue = '';
  dialog.onclose = () => { if (dialog.returnValue === 'ok') submitStep(tripId, step); };
  dialog.showModal();
}

async function submitStep(tripId, step) {
  const key = 'trip:' + tripId;
  home.data[key].sending = true;
  drawTrip(tripId);
  let res;
  try {
    res = await api('step.submit', { tripId, step });
  } catch (err) {
    home.data[key].sending = false;
    drawTrip(tripId);
    if (!relogin(err)) snack(err.message); // pressing again is safe: the first time is kept
    return;
  }
  const t = home.data[key]; // may have been reloaded meanwhile
  t.sending = false;
  t.status = res.status;
  t.steps = t.steps.filter(s => s.step !== step).concat({ step, submittedAt: res.submittedAt });
  drawTrip(tripId);
  snack(`ส่งขั้น ${step} แล้ว ${res.submittedAt.slice(11, 16)} น.`);
}
