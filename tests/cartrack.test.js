const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');
const fakeSpreadsheetApp = require('./fake-sheets');

function setup(code, body) {
  const logs = [], sent = [];
  const gas = loadGas(['Router.gs', 'Sheets.gs', 'OneDrive.gs', 'Cartrack.gs'], {
    SpreadsheetApp: fakeSpreadsheetApp({ Trucks: [[], ['กข-1234 ชบ', true], ['70-5678', true], ['99-9999', true], ['88-8888', false]] }),
    console: { log: m => logs.push(m) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => ({ CARTRACK_USER: 'main', CARTRACK_API_PASSWORD: 'pw' }[k]) }) },
    Utilities: { Charset: {}, base64Encode: s => Buffer.from(s).toString('base64') },
    UrlFetchApp: { fetch: (url, o) => { sent.push({ url, o }); return { getResponseCode: () => code, getContentText: () => JSON.stringify(body) }; } },
  });
  return { gas, logs, sent };
}
const VEHICLES = [{ registration: 'กข-1234 ชบ', speed: 61, ignition: true, location: { latitude: 13.7563 }, driver: 'สมชาย Lee', at: '2027-01-01 14:05:09+07' },
  { registration: '70 5678' }];

test('testCartrack signs in, shows field shapes and checks each active truck', () => {
  const { gas, logs, sent } = setup(200, { data: VEHICLES });
  gas.testCartrack();
  assert.equal(sent[0].o.headers.Authorization, 'Basic ' + Buffer.from('main:pw').toString('base64'));
  const all = logs.join('\n');
  assert.match(all, /location\.latitude \(number\): 00\.0000/);
  assert.match(all, /at \(string\): 0000-00-00 00:00:00\+00/);
  assert.match(all, /แถว 2: ตรงกัน \(registration\)/);
  assert.match(all, /แถว 3: ตรงกันแต่/);
  assert.match(all, /แถว 4: ไม่พบ/);
  assert.doesNotMatch(all, /แถว 5/);
  assert.doesNotMatch(all, /1234|5678|13\.75|สมชาย|Lee|pw/);
});

test('a refused login and an unknown answer are explained without the password', () => {
  assert.throws(() => setup(401, {}).gas.cartrackStatus_(), /401/);
  assert.throws(() => setup(403, {}).gas.cartrackStatus_(), /403/);
  assert.throws(() => setup(200, { odd: 1 }).gas.cartrackStatus_(), /odd/);
});

/* ---------- positions for the customer ---------- */

const TOKEN = 'a'.repeat(64);
const trip = (id, at, plate, status, company = 'PJW') =>
  [id, '2027-01-01', at.slice(11), 1, at, 'MRS', plate, 'D1', '', company, '', status, '', '', ''];
const truck = (registration, more, updated = '2027-01-01 07:31:08+00') =>
  ({ registration, speed: 61.4, location: { updated, latitude: 13.5, longitude: 100.5 }, ...more });

function positions(vehicles) {
  const cache = {}, ttl = {};
  const gas = loadGas(['Steps.gs', 'Router.gs', 'Calc.gs', 'Sheets.gs', 'OneDrive.gs', 'Driver.gs', 'Customer.gs', 'Cartrack.gs'], {
    SpreadsheetApp: fakeSpreadsheetApp({
      Trips: [[], trip('RUN', '2026-12-31 20:00', 'กข 1234', 'S2'), trip('PLAN', '2027-01-01 16:00', '70-5678', 'Planned'),
        trip('DONE', '2026-12-31 20:00', '70-5678', 'Done'), trip('GONE', '2026-12-31 20:00', '70-5678', 'Cancelled'),
        trip('OTHER', '2026-12-31 20:00', '70-5678', 'S1', 'PSF'), trip('FORGOT', '2026-12-31 13:59', '70-5678', 'S3'),
        trip('NO-GPS', '2026-12-31 20:00', '11-1111', 'S1'), trip('NO-PLATE', '2026-12-31 20:00', '', 'S1')],
      Customers: [[], ['C1', 'Co', 'PJW', true]], Config: [[]] }),
    console: { error() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k === 'CUSTOMER_TOKEN_C1' ? TOKEN : null) }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v, s) => { cache[k] = v; ttl[k] = s; } }) },
  });
  let calls = 0;
  gas.nowBangkok_ = () => '2027-01-01 14:00';
  gas.iso_ = d => d.toISOString();
  gas.cartrackStatus_ = () => { calls++; if (!vehicles) throw new Error('down'); return vehicles; };
  const get = (customerToken = TOKEN) => JSON.parse(JSON.stringify(gas.customerPositions_({ auth: { customerToken } })));
  return { gas, get, ttl, calls: () => calls };
}
const codeOf = fn => { try { fn(); } catch (e) { return e.code; } return 'no error'; };

test('customer.positions sends only trucks on the running trips of that account', () => {
  const p = positions([truck('กข-1234'), truck('70-5678'), truck('55-5555')]);
  assert.deepEqual(p.get(), { positions: [{ tripId: 'RUN', lat: 13.5, lng: 100.5 }] }); // no speed or time
  p.get();
  assert.equal(p.calls(), 1); // cached
  assert.equal(p.ttl.gps, 300);
  assert.equal(codeOf(() => p.get('b'.repeat(64))), 'CUSTOMER_LINK');
});

test('when Cartrack is down only the map fails, and it is not asked again at once', () => {
  const p = positions(null);
  assert.equal(codeOf(() => p.get()), 'GPS_DOWN');
  assert.equal(codeOf(() => p.get()), 'GPS_DOWN');
  assert.equal(p.calls(), 1);
  assert.equal(p.ttl.gps, 60);
});

test('positions without a place or a time are left out, and other time zones are read correctly', () => {
  const { gas } = positions([]);
  const at = updated => (gas.cartrackPosition_(truck('A', {}, updated)) || {}).at;
  assert.equal(at('2027-01-01 14:31:08+07'), '2027-01-01T07:31:08.000Z');
  assert.equal(at('2027-01-01 14:31:08.25+07:00'), '2027-01-01T07:31:08.000Z');
  assert.equal(at(null), undefined);
  assert.equal(at('yesterday'), undefined);
  assert.equal(gas.cartrackPosition_({ registration: 'A' }), null);
  assert.equal(gas.cartrackPosition_(truck('A', { location: { updated: '2027-01-01 07:31:08+00', latitude: 0, longitude: 0 } })), null);
  assert.equal(gas.cartrackPosition_(truck('A', { location: { updated: '2027-01-01 07:31:08+00', latitude: null, longitude: 100 } })), null);
});

test('the page drops a position as soon as its trip is done', () => {
  const web = loadGas(['../web/js/ui.js', '../web/js/steps.js', '../web/js/customer-view.js']);
  const t = { tripId: 'RUN', status: 'S2', scheduledAt: '2026-12-31 20:00', destCode: '<b>' };
  const gps = { positions: [{ tripId: 'RUN', lat: 1, lng: 1 }], error: false };
  const html = web.gpsHTML([t], gps);
  assert.match(html, /data-map="RUN"/);
  assert.doesNotMatch(html, /กม\.|จอด|เคลื่อนที่|เมื่อ|<p/);
  assert.equal(web.trucksOf([{ ...t, status: 'Done' }], gps).length, 0);
  assert.match(web.gpsHTML([t], { positions: [], error: true }), /ไม่ได้ชั่วคราว/);
});

test('the map section says whether no truck is running or a running truck has no position yet', () => {
  const web = loadGas(['../web/js/ui.js', '../web/js/steps.js', '../web/js/customer-view.js']);
  const html = (...statuses) => web.fleetHTML({ trips: statuses.map((status, i) => ({ tripId: 'T' + i, status })) }, { positions: [] });
  [html(), html('Planned', 'Done', 'Cancelled')].forEach(h => {
    assert.match(h, /ขณะนี้ไม่มีรถที่กำลังวิ่งงาน/);
    assert.doesNotMatch(h, /กำลังรอ/);
  });
  assert.match(html('Done', 'S2'), /กำลังรอตำแหน่งล่าสุดของรถ/);
  assert.doesNotMatch(html('Done', 'S2'), /ไม่มีรถ/);
});
