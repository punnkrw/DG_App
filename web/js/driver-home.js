// The approved driver's tabs: delivery plan, profile, own trips and past results. The trip page is in driver-trip.js.
// The *HTML functions only turn API data into markup, so tests can run them in Node.

const ROUNDS = [
  { round: 1, icon: 'dark_mode', name: 'รอบ 1 · คืน', hours: '18:00–06:00' },
  { round: 2, icon: 'light_mode', name: 'รอบ 2 · วัน', hours: '06:00–18:00' },
];

const icon = (name, cls = '') => `<span class="ms ${cls}" aria-hidden="true">${name}</span>`;

// How many steps are sent: 'Planned' -> 0, 'S2' -> 2, 'Done' -> 4.
function sentSteps(status) {
  return STEPS.findIndex(s => s.status === status) + 1;
}

function statusChip(status) {
  const n = sentSteps(status);
  if (n === STEPS.length) return `<span class="chip chip-success">${icon('check_circle', 'sm')}เสร็จแล้ว</span>`;
  return n ? `<span class="chip chip-primary">กำลังวิ่ง · ${n}/${STEPS.length}</span>` : '<span class="chip">ยังไม่เริ่ม</span>';
}

/* ---------- delivery plan ---------- */

function slotHTML(t, me) {
  const n = sentSteps(t.status);
  const done = n === STEPS.length;
  // Drivers can open only their own trips; the backend sends no TripID for the others.
  const mine = t.driverCode === me;
  return `<button class="slot ${n && !done ? 'run' : ''} ${mine ? 'mine' : ''}" ${
    t.canOpen ? `data-trip="${esc(t.tripId)}"` : `data-closed="${mine ? 'mine' : 'other'}"`}>
    <span class="t">${esc(t.planTime)}${t.planTime >= '18:00' ? '<small>คืนก่อน</small>' : ''}</span>
    <span class="d">${done ? '<span class="ms" role="img" aria-label="เสร็จแล้ว">check_circle</span>' : ''}${esc(t.destCode)}${
      n && !done ? ` · ${n}/${STEPS.length}` : ''}</span></button>`;
}

function dayHTML(cal, day, onlyMine) {
  const drivers = cal.drivers.filter(d => !onlyMine || d.driverCode === cal.me);
  const trips = cal.trips.filter(t => t.serviceDate === day && drivers.some(d => d.driverCode === t.driverCode));
  const tag = day === cal.today ? 'วันนี้' : day < cal.today ? 'เมื่อวาน' : 'พรุ่งนี้';
  // A plan mistake can put two trips in one round, so a cell shows all of them.
  const cell = (d, r) => {
    const list = trips.filter(t => t.driverCode === d.driverCode && t.round === r.round);
    return `<span class="tt-cell">${list.map(t => slotHTML(t, cal.me)).join('') || '<span class="slot free">ว่าง</span>'}</span>`;
  };
  return `<section class="card day ${day === cal.today ? 'today' : ''}">
    <header class="day-h"><h2 class="title-m">${thaiDate(day, false)} · ${tag}</h2><span class="body-m muted">${trips.length} เที่ยว</span></header>
    <div class="tt"><span></span>${ROUNDS.map(r =>
      `<span class="tt-col">${icon(r.icon, 'sm')}<span>${r.name}<small>${r.hours}</small></span></span>`).join('')}
      ${drivers.map(d => `<span class="tt-name ${d.driverCode === cal.me ? 'me' : ''}">${d.reserve ? 'Reserved' : esc(d.driverCode)}</span>${
        ROUNDS.map(r => cell(d, r)).join('')}`).join('')}
    </div></section>`;
}

function calendarHTML(cal, onlyMine) {
  return `<div class="seg-btns" role="group" aria-label="แสดงแผนของ">
      <button data-mine="0" aria-pressed="${!onlyMine}">${icon('groups', 'sm')}DG-STARS</button>
      <button data-mine="1" aria-pressed="${onlyMine}">${icon('person', 'sm')}DGS</button></div>
    <div class="days">${cal.days.map(d => dayHTML(cal, d, onlyMine)).join('')}</div>`;
}

/* ---------- own trips ---------- */

function tripFacts(t) {
  return `<span>${icon('pin_drop', 'sm')}${esc(t.company ? `${t.company} – ${t.destCode}` : t.destCode)}</span>
    ${t.plate ? `<span>${icon('local_shipping', 'sm')}${esc(t.plate)}</span>` : ''}
    ${t.weightKg === null ? '' : `<span>${icon('scale', 'sm')}${t.weightKg.toLocaleString('en-US')} กก.</span>`}`;
}

function tripCardHTML(t) {
  const n = sentSteps(t.status);
  return `<button class="card trip-card" data-trip="${esc(t.tripId)}">
    <span class="row-wrap"><span class="plan-time">${esc(t.scheduledAt.slice(11))}</span><span class="chip chip-round">รอบ ${t.round}</span>${statusChip(t.status)}</span>
    <span><span class="body-m muted">${thaiDate(t.scheduledAt.slice(0, 10))}</span><br><span class="title-l">${esc(t.destName)}</span>
      <span class="meta body-m muted">${tripFacts(t)}</span></span>
    <span class="prog">${STEPS.map(s => `<span class="${s.step <= n ? 'on' : s.step === n + 1 ? 'next' : ''}"><i></i>${s.name}</span>`).join('')}</span>
    <span class="card-foot">${n < STEPS.length ? `ขั้นถัดไป: ${STEPS[n].name}` : 'ดูรูปและแก้ไข'}${icon('chevron_right')}</span>
  </button>`;
}

function tripsHTML({ trips }) {
  if (!trips.length) {
    return `<div class="card empty">${icon('event_busy')}<h2 class="title-l">ยังไม่มีบริการขนส่ง</h2>
      <p class="body-m muted">เมื่อแอดมินจัดเที่ยวให้คุณ เที่ยวจะแสดงที่นี่ก่อนเวลาแผน 24 ชั่วโมง</p></div>`;
  }
  return `<div class="trips">${trips.map(tripCardHTML).join('')}</div>`;
}

function profileHTML(me) {
  return `<div class="card"><dl class="facts">
    <div><dt class="body-m muted">รหัสพนักงาน</dt><dd>${esc(me.driver.driverCode)}</dd></div>
    <div><dt class="body-m muted">สถานะ</dt><dd>ใช้งานได้</dd></div>
    <div><dt class="body-m muted">บัญชี LINE</dt><dd>${esc(me.lineName)}</dd></div></dl></div>
    <p class="card body-m visible-note">ลูกค้าเห็นรูปโปรไฟล์ ชื่อ และรหัสของคุณ พร้อมรูปและเวลาที่คุณส่งในแต่ละขั้น แต่ไม่เห็นบัญชี LINE หรือเบอร์โทรของคุณ</p>`;
}

// The title area of the profile tab: photo with a change button, job title and name.
function profileHeadHTML(me, busy) {
  const hint = busy ? 'กำลังอัปโหลด…' : me.photoUrl ? 'แตะรูปเพื่อเปลี่ยน' : 'แตะเพื่อเพิ่มรูปโปรไฟล์';
  return `<div class="me-head"><button class="avatar-btn" id="avatar-btn" aria-label="เปลี่ยนรูปโปรไฟล์" ${busy ? 'disabled' : ''}>
      <span class="avatar">${me.photoUrl ? `<img src="${esc(me.photoUrl)}" alt="">` : icon('person')}</span>
      <span class="avatar-edit">${icon('photo_camera', 'sm')}</span></button>
    <div><p class="body-m">${ROLE.replace(' · ', '<br>')}</p><h1 class="headline-m me-name">${esc(me.driver.name)}</h1>
      <p class="body-m" role="status">${hint}</p></div></div>`;
}

function drawProfileHead() {
  if (home.tab !== 'me' || history.state) return;
  document.querySelector('.large-title').innerHTML = profileHeadHTML(home.me, home.photoBusy);
  document.getElementById('avatar-btn').onclick = () => {
    const input = document.getElementById('avatar-file');
    input.value = ''; // so the same file can be chosen again
    input.click();
  };
}

async function onAvatar(e) {
  const file = e.target.files[0];
  if (!file || home.photoBusy) return;
  home.photoBusy = true;
  drawProfileHead();
  try {
    const blob = await profilePhoto(file);
    await api('driver.setPhoto', { dataBase64: await blobToBase64(blob) });
    home.me.photoUrl = URL.createObjectURL(blob);
    snack('เปลี่ยนรูปโปรไฟล์แล้ว');
  } catch (err) {
    if (!relogin(err)) snack(err.message);
  }
  home.photoBusy = false;
  drawProfileHead();
}

/* ---------- past results ---------- */

function historyHTML({ trips }) {
  if (!trips.length) {
    return `<div class="card empty">${icon('fact_check')}<h2 class="title-l">ยังไม่มีผลการปฏิบัติงาน</h2>
      <p class="body-m muted">เที่ยวของคุณใน 7 วันล่าสุดจะแสดงที่นี่</p></div>`;
  }
  const days = [...new Set(trips.map(t => t.serviceDate))];
  return days.map(day => `<h2 class="title-m hist-day">${thaiDate(day)}</h2><div class="trips">${
    trips.filter(t => t.serviceDate === day).map(historyCardHTML).join('')}</div>`).join('');
}

function historyCardHTML(t) {
  return `<section class="card"><div class="row-wrap"><span class="title-m hist-title">${esc(t.scheduledAt.slice(11))} · ${esc(t.destName)}</span>
      <span class="chip chip-round">รอบ ${t.round}</span>${statusChip(t.status)}</div>
    <div class="meta body-m muted">${tripFacts(t)}</div>
    <dl class="facts hist-steps">${STEPS.map(s => {
      const sent = t.steps.find(x => x.step === s.step);
      return `<div><dt class="body-m">${s.step}. ${s.name}</dt><dd>${sent ? `${sent.submittedAt.slice(11, 16)} น.` : '–'}</dd></div>`;
    }).join('')}</dl></section>`;
}

/* ---------- navigation ---------- */

const TABS = {
  calendar: { icon: 'calendar_month', label: 'แผนส่งสินค้า', title: ['แผนส่งสินค้า', 'Delivery Plan'],
    action: 'driver.calendar', html: data => calendarHTML(data, home.onlyMine) },
  me: { icon: 'person', label: 'ผู้ปฏิบัติงาน', head: () => drawProfileHead(), html: () => profileHTML(home.me) },
  trips: { icon: 'route', label: 'บริการขนส่ง<br>ประจำวัน', title: ['บริการขนส่งประจำวัน', 'Delivery Service'],
    action: 'driver.trips', html: tripsHTML },
  history: { icon: 'fact_check', label: 'ผลการ<br>ปฏิบัติงาน', title: ['ตรวจสอบการปฏิบัติงานย้อนหลัง', '7 วันล่าสุด'],
    action: 'driver.history', html: historyHTML },
};
const home = { me: null, tab: 'calendar', onlyMine: false, data: {}, request: 0, photoBusy: false };

function showHome(me) {
  home.me = me;
  history.replaceState(null, ''); // a reload while on a trip page starts again from the tabs
  const nav = document.getElementById('nav');
  nav.innerHTML = Object.entries(TABS).map(([id, t]) =>
    `<button class="nav-item" data-tab="${id}">${icon(t.icon)}<span>${t.label}</span></button>`).join('');
  nav.hidden = false;
  nav.onclick = e => {
    const button = e.target.closest('[data-tab]');
    if (!button) return;
    home.tab = button.dataset.tab;
    if (history.state) history.replaceState(null, '');
    openTab();
  };
  view.onclick = onHomeClick;
  document.getElementById('camera').onchange = onCamera;
  document.getElementById('avatar-file').onchange = onAvatar;
  // The phone's back button returns from a trip to the tabs instead of closing the page.
  window.onpopstate = () => {
    closeScan();
    if (history.state) openTrip(history.state.tripId);
    else openTab();
  };
  openTab();
}

function onHomeClick(e) {
  const el = e.target.closest('[data-trip], [data-closed], [data-mine], [data-back], [data-shoot], [data-retry], [data-submit]');
  if (!el) return;
  const tripId = history.state && history.state.tripId;
  if ('back' in el.dataset) history.back();
  else if (el.dataset.shoot) shoot(tripId, el.dataset.shoot);
  else if (el.dataset.retry) enqueue(shots[tripId + ' ' + el.dataset.retry]);
  else if (el.dataset.submit) askSubmit(tripId, Number(el.dataset.submit));
  else if (el.dataset.mine) {
    home.onlyMine = el.dataset.mine === '1';
    view.innerHTML = TABS.calendar.html(home.data.calendar);
  } else if (el.dataset.trip) {
    history.pushState({ tripId: el.dataset.trip }, '');
    openTrip(el.dataset.trip);
  } else {
    snack(el.dataset.closed === 'other' ? 'ดูรายละเอียดได้เฉพาะเที่ยวของตัวเอง'
      : 'เปิดได้ตั้งแต่ 24 ชั่วโมงก่อนเวลาแผน และดูย้อนหลังได้ 24 ชั่วโมงเมื่อเสร็จแล้ว');
  }
}

function openTab() {
  const id = home.tab;
  const tab = TABS[id];
  document.querySelectorAll('[data-tab]').forEach(b => {
    if (b.dataset.tab === id) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (tab.head) tab.head();
  else setTitle(...tab.title);
  window.scrollTo(0, 0);
  if (tab.action) show(id, tab.action, {}, tab.html, openTab);
  else {
    home.request++;
    view.innerHTML = tab.html();
  }
}

function openTrip(tripId) {
  const known = home.data.trips && home.data.trips.trips.find(t => t.tripId === tripId);
  const title = t => setTitle(t.destName, `${thaiDate(t.scheduledAt.slice(0, 10))} · แผน ${t.scheduledAt.slice(11)} น.`);
  if (known) title(known);
  else setTitle('รายละเอียดเที่ยว');
  window.scrollTo(0, 0);
  show('trip:' + tripId, 'driver.trip', { tripId }, t => { title(t); return tripHTML(t); }, () => openTrip(tripId));
}

// Shows the last data at once, then the fresh data. An answer that arrives after the driver has moved on
// is kept but not drawn.
async function show(key, action, params, html, retry) {
  const request = ++home.request;
  const old = home.data[key];
  view.innerHTML = old ? html(old) : '<p class="muted" role="status">กำลังโหลด…</p>';
  try {
    home.data[key] = await api(action, params);
    if (request === home.request) view.innerHTML = html(home.data[key]);
  } catch (err) {
    if (request !== home.request || relogin(err)) return;
    // Only a lost connection may leave the old data on screen; a refusal means it is no longer valid.
    if (!old || err.code !== 'NETWORK') {
      delete home.data[key];
      showError(err, retry);
      return;
    }
    view.insertAdjacentHTML('afterbegin', `<p class="error stale" role="alert">${esc(err.message)} (กำลังแสดงข้อมูลเดิม)</p>`);
  }
}

let snackTimer;
function snack(text) {
  const el = document.getElementById('snack');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => el.classList.remove('show'), 3500);
}
