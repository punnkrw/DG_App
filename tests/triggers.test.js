const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');
const fakeSpreadsheetApp = require('./fake-sheets');

const TRIPS_HEADER = ['TripID', 'ServiceDate', 'PlanTime', 'Round', 'ScheduledAt', 'DestCode', 'Plate', 'DriverCode',
  'PlannedWeightKg', 'Company', 'BillingPeriod', 'Status', 'FolderItemId', 'Note', 'UpdatedAt'];

// Only the columns an admin types; system columns start blank.
const planRow = (id, date, time, dest, driver, status = '', company = '') =>
  [id, date, time, '', '', dest, '', driver, '', company, '', status, '', '', ''];

function setup(tripRows) {
  const app = fakeSpreadsheetApp({
    Trips: [TRIPS_HEADER, ...tripRows],
    Destinations: [['DestCode', 'Chain', 'Branch', 'DestName', 'Color', 'Active'], ['AAA', '', '', 'A', '', true]],
    Config: [['Key', 'Value'], ['NightCutoff', '18:00'], ['DayStart', '06:00']],
  });
  const lock = { waitLock() {}, releaseLock() { lock.released = true; } };
  const gas = loadGas(['Steps.gs', 'Calc.gs', 'Router.gs', 'Sheets.gs', 'Triggers.gs'], {
    SpreadsheetApp: app,
    LockService: { getScriptLock: () => lock },
  });
  const trips = app.sheets.Trips;
  const edit = (first, last = first) => gas.onTripsEdit({ range: trips.getRange(first, 1, last - first + 1, 1) });
  const get = (row, header) => trips.cell(row, TRIPS_HEADER.indexOf(header) + 1);
  const shown = (row, header) => trips.getRange(row, TRIPS_HEADER.indexOf(header) + 1).getDisplayValues()[0][0];
  return { app, gas, trips, edit, get, shown, lock };
}

test('fills system columns for the plan block and night trips', () => {
  const s = setup([
    planRow('', '2026-11-16', '22:00', 'AAA', 'D1', '', 'PJW'),
    planRow('', '2026-11-16', '06:00', 'AAA', 'D1', '', 'PSF'),
  ]);
  s.edit(2, 3);
  assert.equal(s.get(2, 'TripID'), 'T20261116-01');
  assert.equal(s.get(3, 'TripID'), 'T20261116-02');
  assert.equal(s.shown(2, 'ScheduledAt'), '2026-11-15 22:00');
  assert.equal(s.get(2, 'BillingPeriod'), '2026-11-B');
  assert.equal(s.get(2, 'Company'), 'PJW');
  assert.equal(s.get(3, 'Company'), 'PSF');
  assert.equal(s.get(2, 'Status'), 'Planned');
  assert.equal(s.get(2, 'Round'), 1);
  assert.equal(s.get(3, 'Round'), 2);
  assert.equal(Object.prototype.toString.call(s.get(2, 'UpdatedAt')), '[object Date]');
  assert.ok(s.lock.released);
});

test('existing TripID and Status are kept, UpdatedAt only on edited rows', () => {
  const s = setup([
    planRow('T20261104-05', '2026-11-04', '22:00', 'AAA', 'D1', 'S2'),
    planRow('', '2026-11-04', '06:00', 'AAA', 'D2'),
  ]);
  s.edit(3);
  assert.equal(s.get(2, 'TripID'), 'T20261104-05');
  assert.equal(s.get(2, 'Status'), 'S2');
  assert.equal(s.get(3, 'TripID'), 'T20261104-06');
  assert.equal(s.get(2, 'UpdatedAt'), '');
  assert.equal(Object.prototype.toString.call(s.get(3, 'UpdatedAt')), '[object Date]');
});

const PINK = '#f4cccc';

test('two trips in one round colour both rows; moving one clears them', () => {
  const s = setup([
    planRow('T1', '2026-11-04', '22:00', 'AAA', 'D1'),
    planRow('T2', '2026-11-04', '01:00', 'AAA', 'D1'),
    planRow('T3', '2026-11-04', '06:00', 'AAA', 'D1'),
  ]);
  s.trips.getRange(2, 14).setBackgrounds([['#00ff00']]);
  s.edit(2, 4);
  assert.deepEqual([s.get(2, 'Round'), s.get(3, 'Round'), s.get(4, 'Round')], [1, 1, 2]);
  const bg = (row, col) => s.trips.getRange(row, col).getBackgrounds()[0][0];
  assert.deepEqual([bg(2, 1), bg(3, 1), bg(4, 1)], [PINK, PINK, '#ffffff']);
  s.trips.getRange(3, 8).setValue('D2');
  s.edit(3);
  assert.deepEqual([bg(2, 1), bg(3, 1), bg(4, 1)], ['#ffffff', '#ffffff', '#ffffff']);
  assert.equal(bg(2, 14), '#00ff00'); // a colour the admin set survives
});

test('cancelling a trip removes its round and leaves the others alone', () => {
  const s = setup([planRow('T1', '2026-11-04', '22:00', 'AAA', 'D1'), planRow('T2', '2026-11-04', '06:00', 'AAA', 'D1')]);
  s.edit(2, 3);
  s.trips.getRange(2, 12).setValue('Cancelled');
  s.edit(2);
  assert.equal(s.get(2, 'Round'), '');
  assert.equal(s.get(3, 'Round'), 2);
});

test('edits on other sheets are ignored', () => {
  const s = setup([planRow('', '2026-11-04', '22:00', 'AAA', 'D1')]);
  s.gas.onTripsEdit({ range: s.app.sheets.Destinations.getRange(2, 3) });
  assert.equal(s.get(2, 'TripID'), '');
});

test('an edit to any row puts the ScheduledAt format back on every row, and on no other column', () => {
  const s = setup([
    planRow('', '2026-11-16', '22:00', 'AAA', 'D1'),
    planRow('', '2026-11-17', '06:00', 'AAA', 'D2'),
  ]);
  s.trips.formats['2,5'] = 'm/d/yyyy';
  s.edit(3);
  assert.deepEqual({ ...s.trips.formats }, { '2,5': 'yyyy-mm-dd hh:mm', '3,5': 'yyyy-mm-dd hh:mm' });
});
