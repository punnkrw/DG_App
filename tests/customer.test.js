const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');
const fakeSpreadsheetApp = require('./fake-sheets');

const plain = v => JSON.parse(JSON.stringify(v));
const codeOf = fn => { try { fn(); } catch (e) { return e.code || e.message; } return 'no error'; };
const TOKEN_A = 'a'.repeat(64);
const TOKEN_B = 'b'.repeat(64);

const trip = (id, day, at, status, company = 'PJW', round = 1, driver = 'D1') =>
  [id, day, at.slice(11), round, at, 'MRS', 'PLATE-1', driver, '1,440', company, '', status, 'F-' + id, 'internal note', ''];

function setup() {
  const app = fakeSpreadsheetApp({
    Trips: [[],
      trip('TOO-OLD', '2026-10-04', '2026-10-04 08:00', 'Done'),
      trip('DAY-31', '2026-10-05', '2026-10-05 08:00', 'Done'),
      trip('RUN', '2026-11-04', '2026-11-03 22:00', 'S2'),
      trip('PSF', '2026-11-04', '2026-11-04 08:00', 'Planned', 'PSF', 2, 'D2'),
      trip('GONE', '2026-11-04', '2026-11-04 09:00', 'Cancelled', 'PJW', ''),
      trip('NO-CO', '2026-11-04', '2026-11-04 09:00', 'S1', ''),
      trip('BAD', '2026-11-04', '', 'Planned'),
      trip('TONIGHT', '2026-11-05', '2026-11-04 20:00', 'S1'),
      trip('TOMORROW', '2026-11-05', '2026-11-05 01:00', 'Planned')],
    Drivers: [[], ['D1', 'Ann', 'U-ann', 'Active', '', 'P1', false], ['D2', 'Bee', 'U-bee', 'Active', '', '', false]],
    Destinations: [[], ['MRS', 'Makro', 'รังสิต', 'Makro สาขารังสิต', '#A6A6A6', true], ['MTR', 'Makro', 'ตราด', 'Makro ตราด', '', true]],
    Steps: [[], ['RUN', 1, 't1', 'D1'], ['RUN', 2, 't2', 'D1'], ['GONE', 1, 't1', 'D1']],
    Photos: [[], ['RUN', 'S1_Photo_Ticket', 'I1', 'x.jpg', '', 'D1', 3], ['RUN', 'S2_Doc_2', 'I2', 'x.jpg', '', 'D1', 1],
      ['RUN', 'S3_Photo_Location', 'I3', 'x.jpg', '', 'D1', 1], ['GONE', 'S1_Photo_Ticket', 'I4', 'x.jpg', '', 'D1', 1]],
    Customers: [[], ['C01', 'Both Co', 'PJW, PSF', true], ['C02', 'PSF Co', 'PSF', true], ['C03', 'Off Co', 'PJW', false], ['', '', '', false]],
    Config: [[], ['CustomerLookbackDays', 31]],
  });
  const props = { CUSTOMER_TOKEN_C01: TOKEN_A, CUSTOMER_TOKEN_C02: TOKEN_B, CUSTOMER_TOKEN_C03: 'c'.repeat(64) };
  const logs = [];
  let uuid = 0;
  const gas = loadGas(['Steps.gs', 'Router.gs', 'Calc.gs', 'Sheets.gs', 'Auth.gs', 'OneDrive.gs', 'Driver.gs', 'Customer.gs'], {
    SpreadsheetApp: app, console: { error() {}, warn() {}, log: m => logs.push(m) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: { getUuid: () => `0000000${++uuid}-0000-4000-8000-000000000000` },
  });
  gas.nowBangkok_ = () => '2026-11-04 21:00';
  gas.nowIso_ = () => 'now';
  gas.iso_ = v => 'iso:' + v;
  gas.tripLinks_ = (folder, ids) => Object.fromEntries(ids.map(id => [id, { thumbUrl: 'th/' + id, url: 'dl/' + id }]));
  gas.thumbnailUrl_ = id => 'th/' + id;
  return { gas, app, props, logs };
}
const as = (customerToken, more) => ({ auth: { customerToken }, ...more });

test('wrong, short, missing and switched-off links are refused alike', () => {
  const { gas, props } = setup();
  props.CUSTOMER_TOKEN_C02 = 'short';
  ['x'.repeat(64), 'short', '', undefined, null, {}, [TOKEN_A], 'c'.repeat(64)].forEach(t => {
    assert.equal(codeOf(() => gas.customerTrips_(as(t))), 'CUSTOMER_LINK', String(t));
    assert.equal(codeOf(() => gas.customerTrip_(as(t, { tripId: 'RUN' }))), 'CUSTOMER_LINK');
  });
  assert.equal(codeOf(() => gas.customerTrips_({})), 'CUSTOMER_LINK');
});

test('customer.trips gives 31 days up to today plus night trips already under way', () => {
  const d = plain(setup().gas.customerTrips_(as(TOKEN_A)));
  assert.equal(d.customerName, 'Both Co');
  assert.equal(d.today, '2026-11-04');
  assert.deepEqual(d.trips.map(t => t.tripId), ['DAY-31', 'RUN', 'PSF', 'GONE', 'TONIGHT']);
  assert.deepEqual(d.dests, [{ destCode: 'MRS', destName: 'Makro สาขารังสิต', color: '#A6A6A6' }]);
});

test('an account sees only its own companies', () => {
  const { gas } = setup();
  assert.deepEqual(plain(gas.customerTrips_(as(TOKEN_B))).trips.map(t => t.tripId), ['PSF']);
  assert.equal(codeOf(() => gas.customerTrip_(as(TOKEN_B, { tripId: 'RUN' }))), 'TRIP_NOT_FOUND');
});

test('customer.trip sends confirmed steps and their latest photos only', () => {
  const t = plain(setup().gas.customerTrip_(as(TOKEN_A, { tripId: 'RUN' })));
  assert.deepEqual(t.steps, [{ step: 1, submittedAt: 'iso:t1' }, { step: 2, submittedAt: 'iso:t2' }]);
  assert.deepEqual(t.photos, [{ field: 'S1_Photo_Ticket', thumbUrl: 'th/I1', url: 'dl/I1' },
    { field: 'S2_Doc_2', thumbUrl: 'th/I2', url: 'dl/I2' }]); // no S3 photo, no version number
  assert.deepEqual([t.driverName, t.driverCode, t.driverPhotoUrl], ['Ann', 'D1', 'th/P1']);
});

test('nothing internal reaches the customer', () => {
  const { gas } = setup();
  const all = JSON.stringify([gas.customerTrips_(as(TOKEN_A)), gas.customerTrip_(as(TOKEN_A, { tripId: 'RUN' }))]);
  assert.doesNotMatch(all, /U-ann|U-bee|internal note|version|F-RUN|TOMORROW/);
});

test('unknown, future, old and malformed trip ids are refused alike; a cancelled trip has no photos', () => {
  const { gas } = setup();
  ['TOMORROW', 'TOO-OLD', 'NO-CO', 'BAD', 'NOPE', '', undefined, {}].forEach(tripId =>
    assert.equal(codeOf(() => gas.customerTrip_(as(TOKEN_A, { tripId }))), 'TRIP_NOT_FOUND', String(tripId)));
  const gone = plain(gas.customerTrip_(as(TOKEN_A, { tripId: 'GONE' })));
  assert.deepEqual([gone.steps, gone.photos], [[], []]);
});

test('a trip still opens when OneDrive is down', () => {
  const { gas } = setup();
  gas.tripLinks_ = gas.thumbnailUrl_ = () => { throw new Error('down'); };
  const t = plain(gas.customerTrip_(as(TOKEN_A, { tripId: 'RUN' })));
  assert.equal(t.driverPhotoUrl, null);
  assert.deepEqual(t.photos[0], { field: 'S1_Photo_Ticket', thumbUrl: null, url: null });
});

test('createCustomerLinks makes missing tokens once, for active accounts only', () => {
  const { gas, props, logs } = setup();
  delete props.CUSTOMER_TOKEN_C02;
  delete props.CUSTOMER_TOKEN_C03;
  gas.createCustomerLinks();
  const made = props.CUSTOMER_TOKEN_C02;
  assert.match(made, /^[0-9a-f]{64}$/);
  assert.equal(props.CUSTOMER_TOKEN_C01, TOKEN_A);
  assert.equal(props.CUSTOMER_TOKEN_C03, undefined);
  assert.ok(logs[1].endsWith('customer.html?t=' + made));
  gas.createCustomerLinks();
  assert.equal(props.CUSTOMER_TOKEN_C02, made);
  assert.equal(gas.requireCustomer_(as(made)).name, 'PSF Co');
});

test('tripLinks_ lists the folder once, caches both links and skips files it was not asked for', () => {
  const cache = {};
  const gas = loadGas(['Router.gs', 'OneDrive.gs'], {
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
  });
  let calls = 0;
  gas.graph_ = () => { calls++; return { value: [
    { id: 'I1', thumbnails: [{ medium: { url: 'u1' } }], '@microsoft.graph.downloadUrl': 'd1' },
    { id: 'X', thumbnails: [], '@microsoft.graph.downloadUrl': 'dx' }, { id: '_history' }] }; };
  const want = { I1: { thumbUrl: 'u1', url: 'd1' } };
  assert.deepEqual(plain(gas.tripLinks_('F', ['I1'])), want);
  assert.deepEqual(plain(gas.tripLinks_('F', ['I1'])), want);
  assert.equal(calls, 1);
  assert.deepEqual(plain(gas.tripLinks_('F', ['I1', 'I9'])).I9, { thumbUrl: null, url: null });
  assert.deepEqual(plain(gas.tripLinks_('', ['I1'])), {});
});

/* ---------- page markup ---------- */

const web = loadGas(['../web/js/ui.js', '../web/js/steps.js', '../web/js/customer-view.js']);
const data = () => plain(setup().gas.customerTrips_(as(TOKEN_A)));

test('the plan table counts today without cancelled trips and escapes sheet text', () => {
  const d = data();
  d.trips[1].destName = '<b>';
  d.dests[0].color = 'red;x';
  const html = web.todayHTML(d);
  assert.match(html, /<b>2<\/b>ทั้งหมด/);
  assert.match(html, /&lt;b&gt;/);
  assert.doesNotMatch(html, /red;x/);
  assert.deepEqual([...html.matchAll(/data-trip="([\w-]+)"/g)].map(m => m[1]), ['RUN', 'PSF', 'TONIGHT']); // GONE is cancelled
  assert.match(html, /เริ่มวิ่งแล้วคืนนี้/);
});

test('the calendar opens 7 days plus tonight, and the list opens that day by round', () => {
  const d = data();
  const open = month => [...web.calendarHTML(d, month, d.today).matchAll(/data-day="([\d-]+)" aria-pressed="\w+" \n/g)].map(m => m[1]);
  assert.deepEqual(open('2026-10'), ['2026-10-29', '2026-10-30', '2026-10-31']);
  assert.deepEqual(open('2026-11'), ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']);
  const list = web.dayTripsHTML(d, '2026-11-04', null);
  assert.deepEqual([...list.matchAll(/data-trip="([\w-]+)"/g)].map(m => m[1]), ['RUN', 'PSF', 'GONE']);
});

test('the detail shows operating time, only confirmed photos and no edit marks', () => {
  const t = { ...data().trips[1], driverName: 'Ann', driverPhotoUrl: null,
    steps: [{ step: 1, submittedAt: '2026-11-03T22:05:00+07:00' }],
    photos: [{ field: 'S1_Photo_Yard', thumbUrl: 'a"b', url: 'u' }, { field: 'S2_Doc_1', thumbUrl: 'x', url: 'x' }] };
  const html = web.detailHTML(t, true);
  assert.match(html, /22\.05–… น\./);
  assert.match(html, /a&quot;b/);
  assert.deepEqual([...html.matchAll(/data-photo="(\w+)"/g)].map(m => m[1]), ['S1_Photo_Yard']);
  assert.doesNotMatch(html, /แก้ไข/);
  assert.equal(web.opsTime({ ...t, steps: [...t.steps, { step: 4, submittedAt: '2026-11-04T02:00:00+07:00' }] }), '22.05–02.00 น.');
  assert.equal(web.opsTime({ ...t, steps: [] }), '22.00 น. (ตามแผน)');
});
