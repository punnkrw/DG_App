const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');
const fakeSpreadsheetApp = require('./fake-sheets');

const { addDays, driverCanOpen } = loadGas(['Calc.gs']);
const plain = v => JSON.parse(JSON.stringify(v));
const codeOf = fn => { try { fn(); } catch (e) { return e.code || e.message; } return 'no error'; };
const NOW = '2026-11-04 12:00';

// [TripID, ServiceDate, PlanTime, Round, ScheduledAt, DestCode, Plate, DriverCode, Weight, Company, Period, Status, Folder]
const trip = (id, day, at, driver, status, round = 1) =>
  [id, day, at.slice(11), round, at, 'MRS', 'PLATE-' + id, driver, '1,440', 'PJW', '', status, 'F-' + id, 'note', ''];
const TRIPS = [
  trip('OLD', '2026-11-02', '2026-11-02 01:00', 'D1', 'Done'),
  trip('LATE', '2026-11-02', '2026-11-02 08:00', 'D1', 'S2', 2),
  trip('YDAY', '2026-11-03', '2026-11-03 14:00', 'D1', 'Done', 2),
  trip('MINE', '2026-11-04', '2026-11-03 22:00', 'D1', 'S1'),
  trip('OTHER', '2026-11-04', '2026-11-04 01:00', 'D2', 'S3'),
  trip('GONE', '2026-11-04', '2026-11-04 08:00', 'D1', 'Cancelled', ''),
  trip('NEXT', '2026-11-05', '2026-11-05 14:00', 'D1', 'Planned', 2),
  trip('FAR', '2026-11-06', '2026-11-06 01:00', 'D1', 'Planned'),
  trip('BAD', '2026-11-04', '', 'D1', 'Planned', ''),
];

function setup() {
  const app = fakeSpreadsheetApp({
    Trips: [[], ...TRIPS],
    Drivers: [[],
      ['D3', 'Cat', '', '', '', '', true],
      ['D2', 'Bee', 'U-bee', 'Active', '', '', false],
      ['D1', 'Ann', 'U-ann', 'Active', '', '', false],
      ['D4', 'Dan', '', 'Inactive', '', '', false],
      ['', '', '', '', '', '', false]],
    Destinations: [[], ['MRS', 'Makro', 'รังสิต', 'Makro สาขารังสิต', '', true]],
    Steps: [[], ['MINE', 1, 'step-time', 'D1'], ['OTHER', 1, 'step-time', 'D2']],
    Photos: [[], ['MINE', 'S1_Photo_Ticket', 'I1', 'x.jpg', '', 'D1', 2], ['MINE', 'S1_Photo_Yard', 'I2', 'y.jpg', '', 'D1', 1],
      ['OTHER', 'S1_Photo_Yard', 'I3', 'z.jpg', '', 'D2', 1]],
  });
  const gas = loadGas(['Steps.gs', 'Router.gs', 'Calc.gs', 'Sheets.gs', 'Auth.gs', 'OneDrive.gs', 'Driver.gs'], {
    SpreadsheetApp: app, console: { error() {} },
  });
  const user = { userId: 'U-ann', name: 'Ann' };
  gas.requireUser_ = () => user;
  gas.nowBangkok_ = () => NOW;
  gas.iso_ = v => 'iso:' + v;
  gas.tripThumbnails_ = (folder, ids) => ({ [ids[0]]: folder + '/' + ids[0] });
  return { gas, user };
}

test('addDays crosses months and years', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('driverCanOpen covers 24 hours either side, and any trip under way', () => {
  assert.equal(driverCanOpen('2026-11-05 12:00', 'Planned', NOW), true);
  assert.equal(driverCanOpen('2026-11-05 12:01', 'Planned', NOW), false);
  assert.equal(driverCanOpen('2026-11-01 08:00', 'Planned', NOW), true); // late, still not done
  assert.equal(driverCanOpen('2026-11-01 08:00', 'S3', NOW), true);
  assert.equal(driverCanOpen('2026-11-08 08:00', 'S1', NOW), true);
  assert.equal(driverCanOpen('2026-11-03 12:00', 'Done', NOW), true);
  assert.equal(driverCanOpen('2026-11-03 11:59', 'Done', NOW), false);
  assert.equal(driverCanOpen('2026-11-04 12:00', 'Cancelled', NOW), false);
  assert.equal(driverCanOpen('', 'Planned', NOW), false);
});

test('driver.calendar gives three days, me first, reserve last, without inactive drivers', () => {
  const cal = plain(setup().gas.driverCalendar_({}));
  assert.deepEqual(cal.days, ['2026-11-03', '2026-11-04', '2026-11-05']);
  assert.deepEqual(cal.drivers.map(d => d.driverCode), ['D1', 'D2', 'D3']);
  assert.equal(cal.drivers[2].reserve, true);
  assert.deepEqual(cal.trips.map(t => t.status), ['Done', 'S1', 'S3', 'Planned']); // no cancelled, bad or out-of-range trips
});

test("driver.calendar never sends another driver's TripID, plate, weight or photos", () => {
  const cal = plain(setup().gas.driverCalendar_({}));
  const other = cal.trips.filter(t => t.driverCode !== 'D1');
  assert.deepEqual(other, [{ serviceDate: '2026-11-04', round: 1, driverCode: 'D2', planTime: '01:00', destCode: 'MRS', status: 'S3' }]);
  assert.doesNotMatch(JSON.stringify(cal), /OTHER|PLATE|1,440|note/);
  const mine = cal.trips.filter(t => t.driverCode === 'D1');
  assert.deepEqual(mine.map(t => [t.tripId, t.canOpen]), [['YDAY', true], ['MINE', true], ['NEXT', false]]);
});

test('driver.trips lists only own trips that can be opened, in time order', () => {
  const { trips } = plain(setup().gas.driverTrips_({}));
  assert.deepEqual(trips.map(t => t.tripId), ['LATE', 'YDAY', 'MINE']);
  assert.deepEqual(trips[2], {
    tripId: 'MINE', serviceDate: '2026-11-04', scheduledAt: '2026-11-03 22:00', round: 1, company: 'PJW', destCode: 'MRS',
    destName: 'Makro สาขารังสิต', plate: 'PLATE-MINE', weightKg: 1440, status: 'S1',
  });
});

test('driver.history lists own trips of the last 7 days, newest first, with step times', () => {
  const { gas } = setup();
  const { trips } = plain(gas.driverHistory_({}));
  assert.deepEqual(trips.map(t => t.tripId), ['MINE', 'YDAY', 'LATE', 'OLD']); // no cancelled, future or undated trips
  assert.deepEqual(trips[0].steps, [{ step: 1, submittedAt: 'iso:step-time' }]);
  gas.nowBangkok_ = () => '2026-11-08 12:00';
  assert.deepEqual(plain(gas.driverHistory_({})).trips.map(t => t.tripId).slice(-2), ['LATE', 'OLD']); // day 7
  gas.nowBangkok_ = () => '2026-11-09 12:00';
  assert.deepEqual(plain(gas.driverHistory_({})).trips.map(t => t.tripId), ['FAR', 'NEXT', 'MINE', 'YDAY']); // day 8
});

test('driver.trip returns step times and photos of that trip only', () => {
  const t = plain(setup().gas.driverTrip_({ tripId: 'MINE' }));
  assert.deepEqual(t.steps, [{ step: 1, submittedAt: 'iso:step-time' }]);
  assert.deepEqual(t.photos, [
    { field: 'S1_Photo_Ticket', version: 2, thumbUrl: 'F-MINE/I1' }, { field: 'S1_Photo_Yard', version: 1, thumbUrl: null }]);
});

test('driver.trip refuses other, cancelled, far, unknown and malformed ids alike', () => {
  const { gas } = setup();
  ['OTHER', 'GONE', 'FAR', 'BAD', 'OLD', 'NOPE', '', undefined, {}].forEach(tripId =>
    assert.equal(codeOf(() => gas.driverTrip_({ tripId })), 'TRIP_NOT_FOUND', String(tripId)));
});

test('driver.trip still opens when OneDrive is down', () => {
  const { gas } = setup();
  gas.tripThumbnails_ = () => { throw new Error('down'); };
  assert.deepEqual(plain(gas.driverTrip_({ tripId: 'MINE' })).photos.map(p => p.thumbUrl), [null, null]);
});

test('all four actions need an approved driver', () => {
  const { gas, user } = setup();
  user.userId = 'U-stranger';
  [gas.driverCalendar_, gas.driverTrips_, gas.driverTrip_, gas.driverHistory_].forEach(fn =>
    assert.equal(codeOf(() => fn({ tripId: 'MINE' })), 'NOT_DRIVER'));
});

test('tripThumbnails_ lists the folder once, then uses the cache', () => {
  const cache = {};
  const gas = loadGas(['Router.gs', 'OneDrive.gs'], {
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
  });
  let calls = 0;
  gas.graph_ = () => { calls++; return { value: [
    { id: 'I1', thumbnails: [{ medium: { url: 'u1' } }] }, { id: 'I2', thumbnails: [] }, { id: 'X', thumbnails: [{ medium: { url: 'x' } }] }] }; };
  assert.deepEqual(plain(gas.tripThumbnails_('F', ['I1', 'I2'])), { I1: 'u1' });
  assert.deepEqual(plain(gas.tripThumbnails_('F', ['I1'])), { I1: 'u1' });
  assert.equal(calls, 1);
  assert.deepEqual(plain(gas.tripThumbnails_('', ['I1'])), {});
});

test('the driver page escapes sheet text and opens only trips the backend allows', () => {
  const web = loadGas(['../web/js/ui.js', '../web/js/steps.js', '../web/js/driver-trip.js', '../web/js/driver-home.js']);
  const cal = plain(setup().gas.driverCalendar_({}));
  cal.trips[1].destCode = '<b>';
  const html = web.calendarHTML(cal, false);
  assert.match(html, /&lt;b&gt;/);
  assert.deepEqual([...html.matchAll(/data-trip="(\w+)"/g)].map(m => m[1]), ['YDAY', 'MINE']);
  assert.equal((html.match(/data-closed="other"/g) || []).length, 1);
  assert.match(html, /Reserved/);
  assert.doesNotMatch(web.calendarHTML(cal, true), /D2/);
});

test('the results tab shows each step time and escapes sheet text', () => {
  const web = loadGas(['../web/js/ui.js', '../web/js/steps.js', '../web/js/driver-trip.js', '../web/js/driver-home.js']);
  const data = plain(setup().gas.driverHistory_({}));
  data.trips[0].destName = '<b>';
  data.trips[0].steps = [{ step: 1, submittedAt: '2026-11-03T21:58:00+07:00' }];
  const html = web.historyHTML(data);
  assert.match(html, /21:58 น\./);
  assert.match(html, /&lt;b&gt;/);
  assert.match(web.historyHTML({ trips: [] }), /ยังไม่มีผลการปฏิบัติงาน/);
});
