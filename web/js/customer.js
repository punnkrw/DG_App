// Customer page: opens with the token in the link (?t=...), no sign-in. Refreshes every 60 seconds while on screen.

const REFRESH_MS = 60000;
const view = document.getElementById('view');
const wide = matchMedia('(min-width: 960px)');
const token = new URLSearchParams(location.search).get('t') || '';
const api = (action, params) => callApi(action, { customerToken: token }, params);

const TABS = {
  today: { icon: 'today', label: 'แผนการปฏิบัติงาน<br>ขนส่ง', title: 'แผนการปฏิบัติงานขนส่ง' },
  calendar: { icon: 'calendar_month', label: 'รายงานสถานะ<br>การขนส่ง', title: 'รายงานสถานะการขนส่ง' },
};
// day and month stay null until chosen, so the page follows the date past midnight.
const S = { tab: 'today', day: null, month: null, tripId: null, data: null, trips: {}, at: '', stale: false,
  closed: false, loading: false, nextAt: 0, gps: null };

/* ---------- loading ---------- */

// Draws only when something changed, so a refresh does not reload photos or move the plan table.
async function refresh() {
  if (S.loading || S.closed) return;
  S.loading = true;
  S.nextAt = Date.now() + REFRESH_MS;
  try {
    const [{ at, ...data }] = await Promise.all([api('customer.trips'), S.tripId && loadTrip(S.tripId)]);
    if (S.closed) return; // the trip request found the link closed
    const changed = JSON.stringify(data) !== JSON.stringify(S.data);
    Object.assign(S, { data, at: at.slice(11, 16), stale: false });
    if (changed) render();
    if (data.trips.some(running)) loadPositions(); // not awaited: a slow Cartrack must not hold up the page
  } catch (err) {
    if (err.code === 'CUSTOMER_LINK') closeLink();
    else if (S.data) S.stale = true; // keep the last data on screen and try again in a minute
    else showError(err);
  }
  S.loading = false;
  drawClock();
}

async function loadTrip(tripId) {
  let trip;
  try {
    trip = await api('customer.trip', { tripId });
  } catch (err) {
    if (err.code === 'CUSTOMER_LINK') return closeLink();
    if (err.code !== 'TRIP_NOT_FOUND') {
      // The list or an earlier copy stays on screen; the next refresh tries again.
      S.stale = true;
      return drawClock();
    }
    trip = { missing: err.message };
  }
  if (JSON.stringify(trip) === JSON.stringify(S.trips[tripId])) return;
  S.trips[tripId] = trip;
  if (S.tripId === tripId && S.data) render();
}

let loadingGps = false;
async function loadPositions() {
  if (loadingGps) return;
  loadingGps = true;
  let gps;
  try {
    gps = { positions: (await api('customer.positions')).positions, error: false };
  } catch (err) {
    gps = { positions: S.gps ? S.gps.positions : [], error: true };
  }
  loadingGps = false;
  if (S.closed || JSON.stringify(gps) === JSON.stringify(S.gps)) return;
  S.gps = gps;
  render();
}

function closeLink() {
  S.closed = true;
  document.getElementById('lightbox').close();
  document.getElementById('nav').hidden = true;
  document.getElementById('refresh').hidden = true;
  setTitle('DG Trip Report');
  view.innerHTML = `<div class="card notice">${icon('link_off', 'blob')}<h2 class="title-l">ลิงก์นี้ใช้ไม่ได้</h2>
    <p class="muted">ลิงก์อาจไม่ครบหรือถูกเปลี่ยนแล้ว กรุณาติดต่อ DG เพื่อขอลิงก์ใหม่</p></div>`;
}

function showError(err) {
  view.innerHTML = `<div class="card"><p class="error" role="alert">${esc(err.message || err)}</p>
    <button class="btn btn-tonal" data-refresh>ลองใหม่</button></div>`;
}

/* ---------- drawing ---------- */

function render() {
  const { data } = S;
  const day = S.day || data.today;
  const trip = S.tripId && (S.trips[S.tripId] || data.trips.find(t => t.tripId === S.tripId)
    || { missing: 'เปิดเที่ยวนี้ไม่ได้ ข้อมูลอาจเปลี่ยนไปแล้ว' });
  const page = trip && !wide.matches;
  document.querySelectorAll('[data-tab]').forEach(b => {
    if (b.dataset.tab === S.tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.getElementById('nav').hidden = false;

  if (page) setTitle(trip.destName || 'รายละเอียดเที่ยว', trip.missing ? '' : `${trip.tripId} · แผน ${planTime(trip)} น.`);
  else setTitle(TABS[S.tab].title, data.customerName);
  document.querySelector('.large-title').insertAdjacentHTML('beforeend', '<span class="updated"><i></i><span id="clock"></span></span>');
  drawClock();

  const detail = !trip ? '' : trip.missing
    ? `<section class="card detail"><p>${esc(trip.missing)}</p>${wide.matches ? '<button class="btn btn-tonal" data-back>ปิด</button>' : ''}</section>`
    : detailHTML(trip, wide.matches, S.gps);
  if (page) {
    view.innerHTML = `<button class="back" data-back>${icon('arrow_back')}กลับ</button>${detail}`;
  } else {
    const main = S.tab === 'today' ? todayHTML(data, S.gps, S.tripId)
      : calendarHTML(data, S.month || day.slice(0, 7), day) + dayTripsHTML(data, day, S.tripId);
    view.innerHTML = trip ? `<div class="split"><div>${main}</div>${detail}</div>` : main;
  }
  drawMap();
  if (document.getElementById('lightbox').open) drawPhoto();
}

/* ---------- map ---------- */

// One Leaflet map for the life of the page: it is moved into the new markup after each draw, so the
// customer's zoom and the loaded tiles are kept.
const mapView = { el: null, map: null, pins: null, trips: '' };

function drawMap() {
  const slot = view.querySelector('[data-map]');
  if (!slot) return;
  if (!window.L) {
    slot.innerHTML = '<p class="body-m muted">โหลดแผนที่ไม่ได้ กรุณาเปิดหน้านี้ใหม่</p>';
    return;
  }
  const first = !mapView.map;
  if (first) {
    mapView.el = document.createElement('div');
    mapView.el.className = 'map';
  }
  slot.append(mapView.el);
  if (first) {
    // One finger scrolls the page on phones; two fingers zoom and move the map.
    mapView.map = L.map(mapView.el, { scrollWheelZoom: false, dragging: !L.Browser.mobile });
    // OpenStreetMap needs to know the site. 'origin' sends only its address, never the token in the link.
    L.tileLayer(CONFIG.MAP_TILES, { maxZoom: 19, referrerPolicy: 'origin',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(mapView.map);
    mapView.pins = L.layerGroup().addTo(mapView.map);
  }
  const ids = slot.dataset.map.split(' ');
  const trucks = trucksOf(S.data.trips.filter(t => ids.includes(t.tripId)), S.gps);
  mapView.map.invalidateSize();
  if (mapView.trips !== slot.dataset.map) {
    mapView.trips = slot.dataset.map;
    mapView.map.fitBounds(trucks.map(x => [x.pos.lat, x.pos.lng]), { padding: [48, 48], maxZoom: 13, animate: false });
  }
  mapView.pins.clearLayers();
  // Trucks within about 100 m, e.g. loading at the same factory, share one pin that names them all.
  const places = {};
  trucks.forEach(x => {
    const key = `${x.pos.lat.toFixed(3)} ${x.pos.lng.toFixed(3)}`;
    (places[key] = places[key] || []).push(x);
  });
  Object.values(places).forEach(list => {
    const names = list.map(x => `${planTime(x.trip)} · ${x.trip.destCode}`);
    const label = names.join(', ');
    L.marker([list[0].pos.lat, list[0].pos.lng], { alt: label, keyboard: false, interactive: false,
      icon: L.divIcon({ className: 'pin', iconSize: [34, 34], html: `${icon('local_shipping')}<b>${names.map(esc).join('<br>')}</b>` }) }).addTo(mapView.pins);
  });
}

function drawClock() {
  const el = document.getElementById('clock');
  if (!el || !S.at) return;
  const wait = Math.max(0, Math.ceil((S.nextAt - Date.now()) / 1000));
  el.textContent = `${S.stale ? 'อัปเดตไม่สำเร็จ ข้อมูลเมื่อ' : 'อัปเดตล่าสุด'} ${S.at} น. · ${S.loading ? 'กำลังรีเฟรช…' : `รีเฟรชใน ${wait} วินาที`}`;
  el.parentElement.classList.toggle('stale', S.stale);
}

/* ---------- full-screen photo ---------- */

let photoField = null;
let brokenUrl = null; // a link that failed, so a refresh replaces it once instead of looping

function drawPhoto() {
  const photos = tripPhotos(S.trips[S.tripId] || {});
  const i = photos.findIndex(p => p.field === photoField);
  const box = document.getElementById('lightbox');
  if (i < 0) return box.close();
  const p = photos[i];
  document.getElementById('lb-title').textContent = p.label;
  document.getElementById('lb-step').textContent = p.stepName;
  document.getElementById('lb-count').textContent = `${i + 1} / ${photos.length}`;
  const stage = document.getElementById('lb-stage');
  const url = p.url || p.thumbUrl;
  const shown = stage.querySelector('img');
  if (shown && shown.getAttribute('src') === url) return;
  stage.innerHTML = url ? `<img src="${esc(url)}" alt="${p.label}">` : '<p>โหลดรูปนี้ไม่ได้ กรุณาลองใหม่ภายหลัง</p>';
  if (!url) return;
  stage.querySelector('img').onerror = () => {
    stage.innerHTML = '<p>โหลดรูปนี้ไม่ได้ กำลังขอลิงก์ใหม่…</p>';
    if (brokenUrl === url) { stage.innerHTML = '<p>โหลดรูปนี้ไม่ได้ กรุณาลองใหม่ภายหลัง</p>'; return; }
    brokenUrl = url;
    loadTrip(S.tripId).then(() => { if (box.open) drawPhoto(); });
  };
}

function movePhoto(step) {
  const photos = tripPhotos(S.trips[S.tripId] || {});
  if (!photos.length) return;
  const i = photos.findIndex(p => p.field === photoField);
  photoField = photos[(i + step + photos.length) % photos.length].field;
  drawPhoto();
}

/* ---------- navigation ---------- */

// The browser's back button closes the trip instead of leaving the page.
function openTrip(tripId) {
  if (S.tripId === tripId) return;
  history[S.tripId ? 'replaceState' : 'pushState']({ tripId }, '');
  showTrip(tripId);
}

function showTrip(tripId) {
  const closed = S.tripId;
  S.tripId = tripId;
  render();
  if (!wide.matches) window.scrollTo(0, 0);
  // Keep the trip just opened (wide) or just closed in sight in the table or list it came from.
  const row = [...view.querySelectorAll('[data-trip]')].find(el => el.dataset.trip === (tripId || closed));
  if (row) row.scrollIntoView(wide.matches ? { block: 'nearest', inline: 'nearest' } : { block: 'center', inline: 'center' });
  if (tripId) loadTrip(tripId);
}

function shiftMonth(step) {
  const [y, m] = (S.month || S.day || S.data.today).split('-').map(Number);
  S.month = new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 7);
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-tab], [data-day], [data-month], [data-trip], [data-photo], [data-back], [data-refresh], [data-lb]');
  if (!el) return;
  const d = el.dataset;
  if ('refresh' in d) { refresh(); drawClock(); }
  else if (d.lb === 'close') document.getElementById('lightbox').close();
  else if (d.lb) movePhoto(Number(d.lb));
  else if (d.trip) openTrip(d.trip);
  else if ('back' in d) history.back();
  else if (d.photo) {
    photoField = d.photo;
    brokenUrl = null;
    document.getElementById('lb-stage').innerHTML = '';
    document.getElementById('lightbox').showModal();
    drawPhoto();
  } else {
    if (d.month) shiftMonth(Number(d.month));
    else {
      if (d.tab) S.tab = d.tab;
      else Object.assign(S, { day: d.day === S.data.today ? null : d.day, month: null });
      if (S.tripId) history.replaceState(null, '');
      S.tripId = null;
      if (d.tab) window.scrollTo(0, 0);
    }
    render();
  }
});

document.addEventListener('keydown', e => {
  if (!document.getElementById('lightbox').open) return;
  if (e.key === 'ArrowRight') movePhoto(1);
  if (e.key === 'ArrowLeft') movePhoto(-1);
});

window.addEventListener('popstate', () => {
  if (S.closed || !S.data) return;
  document.getElementById('lightbox').close();
  showTrip((history.state && history.state.tripId) || null);
});
wide.addEventListener('change', () => { if (S.data && !S.closed) render(); });

// Paused while the page is in the background; it catches up as soon as it is on screen again.
function tick() {
  if (S.closed || document.hidden) return;
  if (S.data && Date.now() >= S.nextAt) refresh();
  drawClock();
}

mountShell('แผนการปฏิบัติงานขนส่ง');
document.querySelector('.appbar').insertAdjacentHTML('beforeend',
  `<button class="icon-btn" id="refresh" data-refresh aria-label="รีเฟรชตอนนี้">${icon('refresh')}</button>`);
document.getElementById('nav').innerHTML = Object.entries(TABS).map(([id, t]) =>
  `<button class="nav-item" data-tab="${id}">${icon(t.icon)}<span>${t.label}</span></button>`).join('');
history.replaceState(null, ''); // a reload starts again from the tabs
history.scrollRestoration = 'manual'; // showTrip() decides where to scroll
if (token) {
  refresh();
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', tick);
} else closeLink();
