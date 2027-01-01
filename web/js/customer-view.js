// Markup of the customer page. Every function only turns API data into HTML, so tests can run them in Node.
// What is selected and when to refresh is in customer.js.

const CALENDAR_DAYS = 7;
const TH_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const ROUNDS = [
  { round: 1, icon: 'dark_mode', name: 'รอบ 1 · คืน 18:00–06:00' },
  { round: 2, icon: 'light_mode', name: 'รอบ 2 · วัน 06:00–18:00' },
];

const icon = (name, cls = '') => `<span class="ms ${cls}" aria-hidden="true">${name}</span>`;

// How many steps are confirmed: 'Planned' -> 0, 'S2' -> 2, 'Done' -> 4.
const sentSteps = status => STEPS.findIndex(s => s.status === status) + 1;
const planTime = t => t.scheduledAt.slice(11);
// A cancelled trip has no round, so its plan time decides where it is listed.
const roundOf = t => t.round || (planTime(t) >= '18:00' || planTime(t) < '06:00' ? 1 : 2);
const addDaysTo = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const onDay = (data, day) => data.trips.filter(t => t.serviceDate === day);

function counts(trips) {
  const live = trips.filter(t => t.status !== 'Cancelled');
  const done = live.filter(t => t.status === 'Done').length;
  const plan = live.filter(t => t.status === 'Planned').length;
  return { all: live.length, done, plan, run: live.length - done - plan, cancel: trips.length - live.length };
}

function barHTML(c) {
  const width = n => `style="width:${c.all ? (n / c.all) * 100 : 0}%"`;
  return `<div class="stack" aria-hidden="true"><i class="d" ${width(c.done)}></i><i class="r" ${width(c.run)}></i></div>`;
}

function emptyHTML(text) {
  return `<div class="card empty">${icon('event_busy', 'blob')}<p class="title-m">${text}</p></div>`;
}

/* ---------- truck positions ---------- */

const running = t => sentSteps(t.status) > 0 && t.status !== 'Done';

// Positions of trips that are still running, each with its trip. gps is { positions, error }, or null before it loads.
function trucksOf(trips, gps) {
  return gps ? trips.filter(running).map(trip => ({ trip, pos: gps.positions.find(p => p.tripId === trip.tripId) })).filter(x => x.pos) : [];
}

// The map and nothing else about the truck. customer.js puts the map itself into [data-map] after drawing.
function gpsHTML(trips, gps) {
  const trucks = trucksOf(trips, gps);
  const note = !gps ? 'กำลังโหลดตำแหน่งรถ…' : gps.error ? 'ดูตำแหน่งรถล่าสุดไม่ได้ชั่วคราว' : trucks.length ? '' : 'กำลังรอตำแหน่งล่าสุดของรถ';
  return `${trucks.length ? `<div data-map="${esc(trucks.map(x => x.trip.tripId).join(' '))}"></div>` : ''}${
    note ? `<p class="body-m muted">${note}</p>` : ''}`;
}

function fleetHTML(data, gps) {
  const trips = data.trips.filter(running);
  return `<div class="sec-h"><h2 class="title-m">รายงานสถานะการเดินรถ</h2></div><section class="card">${
    trips.length ? gpsHTML(trips, gps) : '<p class="body-m muted">ขณะนี้ไม่มีรถที่กำลังวิ่งงาน</p>'}</section>`;
}

/* ---------- menu 1: today ---------- */

// selected is the trip open beside this page on a wide screen. Its detail has the map while it is running,
// and there is only one map, so the fleet map steps aside.
function todayHTML(data, gps, selected) {
  const open = data.trips.find(t => t.tripId === selected);
  const c = counts(onDay(data, data.today));
  const tonight = addDaysTo(data.today, 1);
  return `<section class="card"><div class="sum-h"><h2 class="title-m">จำนวนเที่ยวบริการ · ${thaiDate(data.today)}</h2></div>
      <div class="kpis"><div class="kpi"><b>${c.all}</b>ทั้งหมด</div><div class="kpi"><b>${c.done}</b>เสร็จแล้ว</div>
        <div class="kpi"><b>${c.run}</b>กำลังวิ่ง</div><div class="kpi"><b>${c.plan}</b>ยังไม่เริ่ม</div></div>${barHTML(c)}</section>
    ${open && running(open) ? '' : fleetHTML(data, gps)}
    ${planHTML(data, data.today, 'ตารางการขนส่งวันนี้', selected)}
    ${onDay(data, tonight).length ? planHTML(data, tonight, 'เริ่มวิ่งแล้วคืนนี้ · แผนของ', selected) : ''}`;
}

function cellStatusHTML(t) {
  if (t.status === 'Cancelled') return 'ยกเลิก';
  if (t.status === 'Done') return `${icon('check_circle')}เสร็จแล้ว`;
  const n = sentSteps(t.status);
  return n ? `กำลังวิ่ง ${n}/${STEPS.length}` : 'ยังไม่เริ่ม';
}

// Every trip opens its detail, except a cancelled one.
function planHTML(data, day, title, selected) {
  const trips = onDay(data, day);
  const head = `<div class="sec-h"><h2 class="title-m">${title} · ${thaiDate(day)}</h2>
    <span class="cnt-pill"><b>${counts(trips).all}</b> เที่ยว</span></div>`;
  if (!trips.length) return head + emptyHTML('ไม่มีเที่ยวในวันนี้');
  const color = code => {
    const d = data.dests.find(x => x.destCode === code);
    return d && /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#DFE2E2';
  };
  const times = [...new Set(trips.map(t => t.scheduledAt))].sort();
  const drivers = [...new Set(trips.map(t => t.driverCode))].sort();
  const cell = t => {
    const inner = `<b>${esc(t.destCode)}</b><span>${esc(t.destName)}</span><span>${esc(t.plate)}</span><span class="pc-s">${cellStatusHTML(t)}</span>`;
    const style = `style="background:${color(t.destCode)}"`;
    return t.status === 'Cancelled' ? `<span class="pc cancel" ${style}>${inner}</span>`
      : `<button class="pc" data-trip="${esc(t.tripId)}" aria-pressed="${t.tripId === selected}" ${style}>${inner}</button>`;
  };
  return `${head}<div class="legend body-m">${data.dests.filter(d => trips.some(t => t.destCode === d.destCode)).map(d =>
      `<span><i style="background:${color(d.destCode)}"></i>${esc(d.destCode)} ${esc(d.destName)}</span>`).join('')}</div>
    <div class="plan-wrap" tabindex="0" role="region" aria-label="${title}"><table class="ptable"><thead><tr><th scope="col">พนักงานขับรถ</th>${times.map(at =>
      `<th scope="col">${at.slice(11)}<small>${at.slice(0, 10) === day ? '&nbsp;' : `คืน ${shortDate(at.slice(0, 10))}`}</small></th>`).join('')}</tr></thead>
    <tbody>${drivers.map(code => `<tr><th scope="row">${esc(code || 'ยังไม่ระบุ')}</th>${times.map(at =>
      `<td>${trips.filter(t => t.driverCode === code && t.scheduledAt === at).map(cell).join('')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

const shortDate = ymd => `${Number(ymd.slice(8))} ${TH_MONTHS[Number(ymd.slice(5, 7)) - 1]}`;

/* ---------- menu 2: calendar and one day's trips ---------- */

// The days that can be chosen: the last 7, plus tomorrow's block once one of its night trips has started.
function dayRange(data) {
  const last = data.trips.reduce((max, t) => (t.serviceDate > max ? t.serviceDate : max), data.today);
  return { from: addDaysTo(data.today, 1 - CALENDAR_DAYS), to: last };
}

function calendarHTML(data, month, day) {
  const [y, m] = month.split('-').map(Number);
  const { from, to } = dayRange(data);
  const blanks = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Array.from({ length: last }, (_, i) => {
    const d = `${month}-${String(i + 1).padStart(2, '0')}`;
    const open = d >= from && d <= to;
    const n = open ? counts(onDay(data, d)).all : 0;
    return `<button class="cal-d ${d === data.today ? 'today' : ''}" data-day="${d}" aria-pressed="${d === day}" ${open ? '' : 'disabled'}
      aria-label="${thaiDate(d)}${n ? ` ${n} เที่ยว` : ''}"><span class="n">${i + 1}</span>${n ? `<span class="cal-pill"><i></i>${n}</span>` : ''}</button>`;
  });
  const arrow = (step, name, label, on) =>
    `<button class="icon-btn" data-month="${step}" aria-label="${label}" ${on ? '' : 'disabled'}>${icon(name)}</button>`;
  return `<section class="card cal" aria-label="ปฏิทิน"><div class="cal-h">
      ${arrow(-1, 'chevron_left', 'เดือนก่อน', month > from.slice(0, 7))}<h2 class="title-m">${TH_MONTHS_FULL[m - 1]} ${y + 543}</h2>
      ${arrow(1, 'chevron_right', 'เดือนถัดไป', month < to.slice(0, 7))}</div>
    <div class="cal-grid">${['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'].map(w => `<span class="cal-wd">${w}</span>`).join('')}${
      '<span></span>'.repeat(blanks)}${cells.join('')}</div>
    <span class="cal-pill"><i></i>จำนวนเที่ยว</span></section>`;
}

function tripRowHTML(t, selected) {
  const n = sentSteps(t.status);
  const off = t.status === 'Cancelled';
  const chip = off ? '<span class="chip chip-line">ยกเลิก</span>'
    : t.status === 'Done' ? `<span class="chip chip-success">${icon('check_circle', 'sm')}เสร็จแล้ว</span>`
      : n ? `<span class="chip chip-primary">${n}/${STEPS.length}</span>` : '<span class="chip">ยังไม่เริ่ม</span>';
  return `<button class="trow" data-trip="${esc(t.tripId)}" aria-pressed="${t.tripId === selected}">
    <span class="tm num ${off ? 'cancel' : ''}">${esc(planTime(t))}</span>
    <span class="${off ? 'cancel' : ''}"><span class="title-m">${esc(t.destName)}</span> <span class="body-m muted">· ${esc(t.destCode)}</span></span>${chip}
    ${off ? '' : `<span class="prog" role="img" aria-label="ยืนยันแล้ว ${n} จาก ${STEPS.length} ขั้น">${STEPS.map(s =>
      `<i class="${s.step <= n ? 'on' : s.step === n + 1 ? 'next' : ''}"></i>`).join('')}</span>`}</button>`;
}

function dayTripsHTML(data, day, selected) {
  const trips = onDay(data, day);
  const c = counts(trips);
  const line = [`${c.all} เที่ยว`, `เสร็จแล้ว ${c.done}`, c.run && `กำลังวิ่ง ${c.run}`, c.cancel && `ยกเลิก ${c.cancel}`];
  return `<div class="sec-h"><h2 class="title-m">${day === data.today ? 'เที่ยววันนี้' : 'เที่ยวของวัน'}</h2></div>
    <section class="card day"><div class="day-h"><div><h3 class="title-m">${thaiDate(day)}</h3>
      <p class="body-m muted">${line.filter(Boolean).join(' · ')}</p></div>${barHTML(c)}</div>
    ${ROUNDS.map(r => ({ r, list: trips.filter(t => roundOf(t) === r.round) })).filter(x => x.list.length).map(({ r, list }) =>
      `<div class="rnd-h">${icon(r.icon, 'sm')}${r.name}</div>${list.map(t => tripRowHTML(t, selected)).join('')}`).join('')}</section>`;
}

/* ---------- trip detail ---------- */

const stepTime = (t, step) => {
  const sent = (t.steps || []).find(s => s.step === step);
  return sent ? sent.submittedAt.slice(11, 16) : '';
};

// Arrival at the origin to unloading done, e.g. 20.00–02.00 น.; before step 1 it is the planned time.
function opsTime(t) {
  const dot = time => time.replace(':', '.');
  const start = stepTime(t, 1);
  return start ? `${dot(start)}–${dot(stepTime(t, STEPS.length)) || '…'} น.` : `${dot(planTime(t))} น. (ตามแผน)`;
}

function serviceChipHTML(t) {
  const n = sentSteps(t.status);
  if (t.status === 'Cancelled') return '<span class="chip chip-line">สถานะการบริการ: ยกเลิก</span>';
  const done = n === STEPS.length;
  return `<span class="chip ${done ? 'chip-success' : n ? 'chip-primary' : ''}">${done ? icon('check_circle', 'sm') : ''}<span>สถานะการบริการ: ${
    done ? 'เสร็จแล้ว' : n ? STEPS[n - 1].name : 'ยังไม่เริ่ม'} (${n}/${STEPS.length})</span></span>`;
}

// The photos of confirmed steps in step and field order, as used by the timeline and the full-screen view.
function tripPhotos(t) {
  return STEPS.flatMap(s => (stepTime(t, s.step) ? s.fields : []).map(f => {
    const p = (t.photos || []).find(x => x.field === f.field);
    return p && { ...p, label: f.label, step: s.step, stepName: s.name };
  }).filter(Boolean));
}

function timelineHTML(t) {
  const photos = tripPhotos(t);
  return `<div>${STEPS.map(s => {
    const time = stepTime(t, s.step);
    const own = photos.filter(p => p.step === s.step);
    return `<div class="tl ${time ? 'done' : ''}"><div class="tl-rail"><span class="tl-dot">${time ? icon('check') : s.step}</span></div>
      <div class="tl-body"><div class="tl-h ${time ? '' : 'muted'}"><h3 class="title-m">${s.name}</h3><span class="body-m num">${time ? `${time} น.` : 'ยังไม่ถึง'}</span></div>
      ${own.length ? `<div class="thumbs">${own.map(p => `<button class="thumb" data-photo="${p.field}" aria-label="ดูรูป${p.label}">${icon('image')}${
        p.thumbUrl || p.url ? `<img src="${esc(p.thumbUrl || p.url)}" alt="">` : ''}<span>${p.label}</span></button>`).join('')}</div>` : ''}</div></div>`;
  }).join('')}</div>`;
}

// t is the full trip, or only its row from the list while the full one is loading.
function detailHTML(t, wide, gps) {
  const fact = (name, value) => `<div><dt class="muted">${name}</dt><dd class="title-m num">${value}</dd></div>`;
  return `<section class="card detail" aria-label="รายละเอียดเที่ยว">
    ${wide ? `<div class="d-head"><div><span class="body-m muted num">${esc(t.tripId)}</span><h2 class="title-l">${esc(t.destName)}</h2></div>
      <button class="icon-btn" data-back aria-label="ปิดรายละเอียด">${icon('close')}</button></div>` : ''}
    <div class="d-chips"><span class="chip chip-line">${thaiDate(t.serviceDate)}</span>${
      t.round ? `<span class="chip chip-round">รอบ ${t.round}</span>` : ''}${serviceChipHTML(t)}</div>
    <div class="facts body-m"><div class="drv"><span class="drv-ph">${
        t.driverPhotoUrl ? `<img src="${esc(t.driverPhotoUrl)}" alt="">` : icon('person')}</span>
      <span><span class="label-m muted">พนักงานขับรถ</span><span class="title-m">${esc(t.driverName || t.driverCode || 'ยังไม่ระบุ')}</span>
        ${t.driverName ? `<span class="muted num">${esc(t.driverCode)}</span>` : ''}</span></div>
      <dl class="kv">${t.steps ? fact('เวลาปฏิบัติการ', opsTime(t)) : ''}
        ${fact('ต้นทาง – ปลายทาง', `${esc(t.company)} – ${esc(t.destCode)}`)}
        ${t.plate ? fact('ทะเบียน', esc(t.plate)) : ''}
        ${t.weightKg === null ? '' : fact('น้ำหนักตามแผน', `${t.weightKg.toLocaleString('en-US')} กก.`)}</dl></div>
    ${running(t) ? `<div><h3 class="title-m">ตำแหน่งรถ</h3>${gpsHTML([t], gps)}</div>` : ''}
    ${t.status === 'Cancelled' ? '<p class="muted">เที่ยวนี้ถูกยกเลิก</p>'
      : t.steps ? timelineHTML(t) : '<p class="muted" role="status">กำลังโหลดรูปและเวลา…</p>'}</section>`;
}
