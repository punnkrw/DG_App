// Truck positions from the Cartrack Fleet API, read on the server only. The login lives in Script Properties.

const CARTRACK_STATUS_URL = 'https://fleetapi-th.cartrack.com/rest/vehicles/status';

const GPS_CACHE_SECONDS = 300; // Cartrack itself updates about every 5 minutes
const GPS_DOWN_SECONDS = 60; // after a failure, how long before Cartrack is asked again

// Positions of every truck as { plate without spaces or dashes: { lat, lng, speed, at } }, shared by all pages.
function truckPositions_() {
  const cache = CacheService.getScriptCache();
  const down = () => new ApiError('GPS_DOWN', 'ดูตำแหน่งรถไม่ได้ชั่วคราว');
  const hit = cache.get('gps');
  if (hit === 'down') throw down();
  if (hit) return JSON.parse(hit);
  const positions = {};
  try {
    cartrackStatus_().forEach(v => {
      const p = cartrackPosition_(v);
      if (p) positions[plainPlate_(v.registration)] = p;
    });
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    cache.put('gps', 'down', GPS_DOWN_SECONDS);
    throw down();
  }
  cache.put('gps', JSON.stringify(positions), GPS_CACHE_SECONDS);
  return positions;
}

// null when the truck has no usable position. Cartrack times look like '2027-01-01 07:31:08+00'.
function cartrackPosition_(v) {
  const loc = v.location || {};
  const time = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.\d+)?([+-]\d{2})(?::?(\d{2}))?$/.exec(loc.updated);
  if (!v.registration || !time || typeof loc.latitude !== 'number' || typeof loc.longitude !== 'number'
    || (loc.latitude === 0 && loc.longitude === 0)) return null;
  const at = new Date(time[1] + 'T' + time[2] + time[3] + ':' + (time[4] || '00'));
  return { lat: loc.latitude, lng: loc.longitude, speed: Math.round(Number(v.speed) || 0), at: iso_(at) };
}

function plainPlate_(s) {
  return String(s).replace(/[\s.-]/g, '');
}

// The latest status of every vehicle the login can see, as Cartrack sends it.
function cartrackStatus_() {
  const login = requiredProp_('CARTRACK_USER') + ':' + requiredProp_('CARTRACK_API_PASSWORD');
  const res = UrlFetchApp.fetch(CARTRACK_STATUS_URL, {
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(login, Utilities.Charset.UTF_8), Accept: 'application/json' },
    muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  if (code === 401) throw new Error('Cartrack ตอบ 401: username, API password หรือ region ไม่ถูกต้อง');
  if (code === 403) throw new Error('Cartrack ตอบ 403: API password นี้ไม่มีสิทธิ์ดูสถานะรถ');
  if (code !== 200) throw new Error('Cartrack ตอบ ' + code);
  const body = JSON.parse(res.getContentText());
  const vehicles = Array.isArray(body) ? body : body.data;
  if (!Array.isArray(vehicles)) throw new Error('Cartrack ตอบรูปแบบที่ไม่รู้จัก: ' + Object.keys(body).join(', '));
  return vehicles;
}

// Run from the Apps Script editor. Logs the field names and the shape of their values (digits as 0, letters
// as x), and whether each active truck is found, by sheet row. No plate, position or name is logged, so the
// log is safe to share.
function testCartrack() {
  const vehicles = cartrackStatus_();
  console.log('เชื่อม Cartrack สำเร็จ พบรถ ' + vehicles.length + ' คัน');
  if (!vehicles.length) return;
  console.log('ฟิลด์ของรถคันแรก:\n' + fieldShapes_(vehicles[0], '').join('\n'));

  readRows_('Trucks').forEach((truck, i) => {
    const plate = String(truck.Plate).trim();
    if (!plate || truck.Active !== true) return;
    const find = same => vehicles.reduce((field, v) => field
      || Object.keys(v).find(k => typeof v[k] === 'string' && same(v[k])) || '', '');
    const exact = find(v => v === plate);
    const close = exact || find(v => plainPlate_(v) === plainPlate_(plate));
    console.log('Trucks แถว ' + (i + 2) + ': ' + (exact ? 'ตรงกัน (' + exact + ')'
      : close ? 'ตรงกันแต่เว้นวรรคหรือขีดต่างกัน (' + close + ')' : 'ไม่พบใน Cartrack'));
  });
}

function fieldShapes_(value, name) {
  if (value && typeof value === 'object') {
    return Object.keys(value).reduce((all, k) =>
      all.concat(fieldShapes_(value[k], Array.isArray(value) ? name + '[]' : name ? name + '.' + k : k)), []);
  }
  const shape = typeof value === 'boolean' || value === null ? value
    : String(value).replace(/\d/g, '0').replace(/[\p{L}\p{M}]/gu, 'x').slice(0, 40);
  return [name + ' (' + typeof value + '): ' + shape];
}
