const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');
const fakeSpreadsheetApp = require('./fake-sheets');

const HEAD = ['DriverCode', 'Name', 'LineUserId', 'Status', 'RegisteredAt', 'PhotoItemId', 'Reserve'];

// The signed-in LINE user is whatever `user` holds; token checks are covered in auth.test.js.
function setup({ locked = false } = {}) {
  const app = fakeSpreadsheetApp({ Drivers: [HEAD,
    ['D1', 'Ann', 'U-ann', 'Active', '', '', ''],
    ['D2', 'Bee', '', '', '', '', ''],
    ['D3', 'Cat', '', 'Inactive', '', '', ''],
    ['D4', 'Dan', '', 'Active', '', 'photo', true],
    ['', '', '', '', '', '', false]] });
  const lock = { held: false, tryLock() { if (locked) return false; return (this.held = true); }, releaseLock() { this.held = false; } };
  const gas = loadGas(['Steps.gs', 'Router.gs', 'Sheets.gs', 'Auth.gs', 'Driver.gs'], {
    SpreadsheetApp: app, LockService: { getScriptLock: () => lock },
  });
  const user = { userId: 'U-new', name: 'Line Name' };
  gas.requireUser_ = () => ({ ...user });
  const register = driverCode => JSON.parse(JSON.stringify(gas.driverRegister_({ driverCode, userId: 'U-spoofed' })));
  return { gas, app, user, lock, register, rows: app.sheets.Drivers.rows };
}
const codeOf = fn => { try { fn(); } catch (e) { return e.code || e.message; } return 'no error'; };

test('an unregistered user is offered only free, usable driver rows', () => {
  const { gas, user } = setup();
  assert.deepEqual(JSON.parse(JSON.stringify(gas.driverMe_({}).choices)), [{ driverCode: 'D2', name: 'Bee' }, { driverCode: 'D4', name: 'Dan' }]);
  user.userId = 'U-ann';
  assert.equal('choices' in gas.driverMe_({}), false);
});

test('register links the verified user as Pending and keeps the rest of the row', () => {
  const { register, rows, app, lock } = setup();
  const me = register('D4'); // even a row the admin preset to Active needs approval
  assert.deepEqual(me.driver, { driverCode: 'D4', name: 'Dan', status: 'Pending' });
  assert.deepEqual(rows[4].slice(0, 4), ['D4', 'Dan', 'U-new', 'Pending']);
  assert.ok(rows[4][4] instanceof Date || Object.prototype.toString.call(rows[4][4]) === '[object Date]');
  assert.deepEqual(rows[4].slice(5), ['photo', true]);
  assert.match(app.sheets.Drivers.notes['5,3'], /Line Name/);
  assert.equal(lock.held, false);
});

test('a pending driver is not a driver until the admin sets Active', () => {
  const { gas, register, rows } = setup();
  register('D2');
  assert.equal(codeOf(() => gas.requireDriver_({})), 'NOT_DRIVER');
  rows[2][3] = 'Active';
  assert.equal(gas.requireDriver_({}).driver.DriverCode, 'D2');
});

test('repeating a request changes nothing, and does not undo an approval', () => {
  const { register, rows } = setup();
  register('D2');
  rows[2][3] = 'Active';
  const before = rows[2].slice();
  assert.equal(register('D2').driver.status, 'Active');
  assert.deepEqual(rows[2], before);
});

test('taken, inactive, unknown, blank and second codes are refused without writing', () => {
  const { register, rows, user, lock } = setup();
  const before = JSON.stringify(rows);
  assert.equal(codeOf(() => register('D1')), 'DRIVER_TAKEN');
  assert.equal(codeOf(() => register('D3')), 'DRIVER_TAKEN');
  assert.equal(codeOf(() => register('NOPE')), 'DRIVER_NOT_FOUND');
  assert.equal(codeOf(() => register('')), 'BAD_REQUEST');
  assert.equal(codeOf(() => register(undefined)), 'BAD_REQUEST');
  user.userId = 'U-ann';
  assert.equal(codeOf(() => register('D2')), 'ALREADY_REGISTERED');
  assert.equal(JSON.stringify(rows), before);
  assert.equal(lock.held, false);
});

test('a busy lock gives BUSY instead of writing', () => {
  const { register, rows } = setup({ locked: true });
  assert.equal(codeOf(() => register('D2')), 'BUSY');
  assert.equal(rows[2][2], '');
});
