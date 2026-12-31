const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');
const fakeSpreadsheetApp = require('./fake-sheets');

const plain = v => JSON.parse(JSON.stringify(v));
const codeOf = fn => { try { fn(); } catch (e) { return e.code || e.message; } return 'no error'; };
const JPEG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 1, 2]).toString('base64');

function setup() {
  const app = fakeSpreadsheetApp({ Drivers: [[],
    ['D2', 'Bee', 'U-bee', 'Pending', '', '', ''],
    ['D1', 'Ann', 'U-ann', 'Active', '', '', '']] });
  const lock = { held: false, tryLock() { return (this.held = true); }, releaseLock() { this.held = false; } };
  const gas = loadGas(['Steps.gs', 'Router.gs', 'Calc.gs', 'Sheets.gs', 'Auth.gs', 'OneDrive.gs', 'Driver.gs', 'Report.gs'], {
    SpreadsheetApp: app, LockService: { getScriptLock: () => lock }, console: { error() {} },
    Utilities: { base64Decode: s => Array.from(new Int8Array(Buffer.from(s, 'base64'))), formatDate: () => 'STAMP' },
  });
  const user = { userId: 'U-ann', name: 'Ann' };
  gas.requireUser_ = () => user;
  const calls = [];
  gas.uploadJpeg_ = (folder, name) => {
    assert.equal(lock.held, false, 'uploads must stay outside the lock');
    calls.push('put ' + folder + '/' + name);
    return { itemId: 'I' + calls.length, folderId: 'F' };
  };
  gas.moveToHistory_ = (id, folder, name) => calls.push('move ' + id + ' ' + folder + ' ' + name);
  gas.thumbnailUrl_ = id => 'thumb/' + id;
  const setPhoto = (dataBase64 = JPEG) => plain(gas.driverSetPhoto_({ dataBase64, driverCode: 'D2' }));
  return { gas, user, calls, setPhoto, rows: app.sheets.Drivers.rows };
}

test('a profile photo is saved on the caller row, and driver.me returns its thumbnail', () => {
  const { gas, calls, setPhoto, rows } = setup();
  assert.equal('photoUrl' in gas.driverMe_({}), false);
  setPhoto();
  assert.deepEqual(calls, ['put DG-Reports/drivers/D1.jpg']);
  assert.deepEqual([rows[1][5], rows[2][5]], ['', 'I1']);
  assert.equal(gas.driverMe_({}).photoUrl, 'thumb/I1');
});

test('replacing moves the old profile photo to _history first', () => {
  const { calls, setPhoto, rows } = setup();
  setPhoto();
  setPhoto();
  assert.deepEqual(calls.slice(1), ['move I1 DG-Reports/drivers D1_STAMP.jpg', 'put DG-Reports/drivers/D1.jpg']);
  assert.equal(rows[2][5], 'I3');
});

test('bad files and unapproved drivers are refused before OneDrive is touched', () => {
  const { user, calls, setPhoto } = setup();
  const big = Buffer.alloc(1024 * 1024 + 1); big.set([0xFF, 0xD8, 0xFF]);
  assert.equal(codeOf(() => setPhoto(big.toString('base64'))), 'PHOTO_TOO_BIG');
  assert.equal(codeOf(() => setPhoto(Buffer.from('PNG!').toString('base64'))), 'BAD_PHOTO');
  user.userId = 'U-bee';
  assert.equal(codeOf(() => setPhoto()), 'NOT_DRIVER');
  assert.deepEqual(calls, []);
});

test('driver.me still answers when OneDrive is down', () => {
  const { gas, setPhoto } = setup();
  setPhoto();
  gas.thumbnailUrl_ = () => { throw new Error('down'); };
  assert.equal(gas.driverMe_({}).driver.driverCode, 'D1');
});

test('the profile crop is a centred square of at most 512 px', () => {
  const { cropSquare } = loadGas(['../web/js/image.js']);
  assert.deepEqual(plain(cropSquare(3000, 4000, 512)), { x: 0, y: 500, side: 3000, width: 512, height: 512 });
  assert.deepEqual(plain(cropSquare(400, 300, 512)), { x: 50, y: 0, side: 300, width: 300, height: 300 });
});
