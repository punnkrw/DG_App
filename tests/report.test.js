const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');
const fakeSpreadsheetApp = require('./fake-sheets');

const plain = v => JSON.parse(JSON.stringify(v));
const codeOf = fn => { try { fn(); } catch (e) { return e.code || e.message; } return 'no error'; };
const JPEG = Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 1, 2]).toString('base64');
const STEP1 = ['S1_Photo_Ticket', 'S1_Photo_Yard', 'S1_Photo_Temp'];

// OneDrive is a fake that behaves like Graph: a file keeps its id when moved, and an upload to a used name overwrites.
function setup() {
  const trip = (id, driver, status) => [id, '2026-11-04', '01:00', 1, '2026-11-04 01:00', 'MRS', 'P', driver, '1', 'PJW', '', status, '', '', ''];
  const app = fakeSpreadsheetApp({
    Trips: [[], trip('OTHER', 'D2', 'Planned'), trip('T1', 'D1', 'Planned'), trip('GONE', 'D1', 'Cancelled')],
    Drivers: [[], ['D1', 'Ann', 'U-ann', 'Active', '', '', ''], ['D2', 'Bee', 'U-bee', 'Active', '', '', '']],
    Steps: [['TripID']], Photos: [['TripID']], EditLog: [['Timestamp']],
  });
  const lock = { held: false, tryLock() { return (this.held = true); }, releaseLock() { this.held = false; } };
  const gas = loadGas(['Steps.gs', 'Router.gs', 'Calc.gs', 'Sheets.gs', 'Auth.gs', 'OneDrive.gs', 'Driver.gs', 'Report.gs'], {
    SpreadsheetApp: app, LockService: { getScriptLock: () => lock },
    Utilities: { base64Decode: s => Array.from(new Int8Array(Buffer.from(s, 'base64'))) },
  });
  const user = { userId: 'U-ann' };
  gas.requireUser_ = () => user;
  gas.nowBangkok_ = () => '2026-11-04 12:00';
  let clock = 0;
  gas.iso_ = d => d.toISOString();
  const files = {};
  const drive = { files, folders: [], fail: false };
  gas.uploadJpeg_ = (folder, name) => {
    assert.equal(lock.held, false, 'uploads must stay outside the lock');
    if (drive.fail) throw new Error('network');
    drive.folders.push(folder.id || folder);
    const same = Object.keys(files).find(id => files[id] === name);
    const id = same || 'I' + (++clock);
    files[id] = name;
    return { itemId: id, folderId: 'FOLDER' };
  };
  gas.moveToHistory_ = (id, folder, name) => { files[id] = '_history/' + name; };
  const upload = (field, x = {}) => plain(gas.photoUpload_({ tripId: 'T1', field, dataBase64: JPEG, ...x }));
  const submit = (step, x = {}) => plain(gas.stepSubmit_({ tripId: 'T1', step, ...x }));
  return { gas, sheets: app.sheets, user, drive, upload, submit, tripRow: () => app.sheets.Trips.rows.find(r => r[0] === 'T1') };
}

test('a first photo is recorded as version 1 and the trip remembers its folder', () => {
  const { upload, sheets, drive, tripRow } = setup();
  assert.deepEqual(upload(STEP1[0]), { field: STEP1[0], version: 1 });
  upload(STEP1[1]);
  assert.deepEqual(sheets.Photos.rows[1].slice(0, 4), ['T1', STEP1[0], 'I1', 'S1_Photo_Ticket.jpg']);
  assert.equal(sheets.Photos.rows[1][6], 1);
  assert.equal(tripRow()[12], 'FOLDER');
  assert.deepEqual(drive.folders, ['DG-Reports/2026/11/2026-11-04_T1_MRS', 'FOLDER']);
  assert.equal(sheets.EditLog.rows.length, 1);
});

test('replacing keeps the old file in _history, raises the version, logs it and leaves step times alone', () => {
  const { upload, submit, sheets, drive } = setup();
  STEP1.forEach(f => upload(f));
  submit(1);
  const steps = JSON.stringify(sheets.Steps.rows);
  assert.equal(upload(STEP1[0]).version, 2);
  assert.equal(upload(STEP1[0]).version, 3);
  assert.equal(drive.files.I1, '_history/S1_Photo_Ticket_v1.jpg');
  assert.equal(drive.files.I4, '_history/S1_Photo_Ticket_v2.jpg');
  assert.equal(sheets.Photos.rows.length, 4);
  assert.deepEqual(sheets.EditLog.rows.slice(1).map(r => r.slice(1)), [
    ['D1', 'driver', 'T1', STEP1[0], '_history/S1_Photo_Ticket_v1.jpg', 'S1_Photo_Ticket.jpg (v2)'],
    ['D1', 'driver', 'T1', STEP1[0], '_history/S1_Photo_Ticket_v2.jpg', 'S1_Photo_Ticket.jpg (v3)']]);
  assert.equal(JSON.stringify(sheets.Steps.rows), steps);
});

test('a replacement that fails halfway loses nothing and works on retry', () => {
  const { upload, sheets, drive } = setup();
  upload(STEP1[0]);
  drive.fail = true;
  assert.equal(codeOf(() => upload(STEP1[0])), 'network');
  assert.equal(sheets.Photos.rows[1][2], 'I1');
  drive.fail = false;
  assert.equal(upload(STEP1[0]).version, 2);
  assert.equal(drive.files.I1, '_history/S1_Photo_Ticket_v1.jpg');
  assert.equal(drive.files.I2, 'S1_Photo_Ticket.jpg');
});

test('a cropped document keeps its original, one file per version, and only the cropped one is recorded', () => {
  const { upload, submit, sheets, drive } = setup();
  STEP1.forEach(f => upload(f, { originalBase64: JPEG })); // ignored: not documents
  submit(1);
  const first = Object.keys(drive.files).length;
  assert.equal(codeOf(() => upload('S2_Doc_1', { originalBase64: Buffer.from('PNG!').toString('base64') })), 'BAD_PHOTO');
  assert.equal(Object.keys(drive.files).length, first);
  upload('S2_Doc_1', { originalBase64: JPEG });
  upload('S2_Doc_1', { originalBase64: JPEG });
  assert.deepEqual(Object.values(drive.files).filter(n => n.includes('Doc')).sort(),
    ['S2_Doc_1.jpg', '_history/S2_Doc_1_v1.jpg', '_original/S2_Doc_1_v1.jpg', '_original/S2_Doc_1_v2.jpg']);
  const row = sheets.Photos.rows.find(r => r[1] === 'S2_Doc_1');
  assert.equal(drive.files[row[2]], 'S2_Doc_1.jpg');
});

test('bad fields, files, trips and later steps are refused without writing', () => {
  const { upload, sheets, drive } = setup();
  assert.equal(codeOf(() => upload('S9_Photo_X')), 'BAD_FIELD');
  assert.equal(codeOf(() => upload(undefined)), 'BAD_FIELD');
  assert.equal(codeOf(() => upload(STEP1[0], { dataBase64: undefined })), 'BAD_PHOTO');
  assert.equal(codeOf(() => upload(STEP1[0], { dataBase64: Buffer.from('PNG!').toString('base64') })), 'BAD_PHOTO');
  const big = Buffer.alloc(4 * 1024 * 1024 + 1); big.set([0xFF, 0xD8, 0xFF]);
  assert.equal(codeOf(() => upload(STEP1[0], { dataBase64: big.toString('base64') })), 'PHOTO_TOO_BIG');
  assert.equal(codeOf(() => upload('S2_Photo_Door')), 'STEP_ORDER');
  ['OTHER', 'GONE', 'NOPE'].forEach(tripId => assert.equal(codeOf(() => upload(STEP1[0], { tripId })), 'TRIP_NOT_FOUND'));
  assert.equal(sheets.Photos.rows.length, 1);
  assert.deepEqual(drive.files, {});
});

test('a trip runs through all four steps in order', () => {
  const { gas, upload, submit, tripRow, sheets } = setup();
  const { STEPS } = { STEPS: require('../steps.json').steps || require('../steps.json') };
  assert.equal(codeOf(() => submit(2)), 'STEP_ORDER');
  STEPS.forEach(s => {
    const required = s.fields.filter(f => f.required);
    required.slice(1).forEach(f => upload(f.field));
    assert.equal(codeOf(() => submit(s.step)), 'PHOTOS_MISSING');
    upload(required[0].field);
    assert.equal(submit(s.step).status, s.status);
    assert.equal(tripRow()[11], s.status);
  });
  assert.deepEqual(sheets.Steps.rows.slice(1).map(r => [r[0], r[1], r[3]]), [1, 2, 3, 4].map(n => ['T1', n, 'D1']));
  assert.ok(gas);
});

test('confirming twice keeps the first time', async () => {
  const { upload, submit, sheets } = setup();
  STEP1.forEach(f => upload(f));
  const first = submit(1);
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(submit(1), first);
  assert.equal(sheets.Steps.rows.length, 2);
});

test('submit refuses other drivers, cancelled trips and unknown steps', () => {
  const { submit, sheets } = setup();
  ['OTHER', 'GONE', undefined].forEach(tripId => assert.equal(codeOf(() => submit(1, { tripId })), 'TRIP_NOT_FOUND'));
  [0, 5, '1', undefined].forEach(step => assert.equal(codeOf(() => submit(step)), 'BAD_REQUEST'));
  assert.equal(sheets.Steps.rows.length, 1);
});

test('after the admin changes the driver mid-trip, only the new driver can go on', () => {
  const { upload, submit, user, tripRow } = setup();
  STEP1.forEach(f => upload(f));
  submit(1);
  tripRow()[7] = 'D2';
  assert.equal(codeOf(() => upload(STEP1[0])), 'TRIP_NOT_FOUND');
  assert.equal(codeOf(() => submit(2)), 'TRIP_NOT_FOUND');
  user.userId = 'U-bee';
  assert.equal(upload(STEP1[0]).version, 2);
  assert.equal(upload('S2_Photo_Seal').version, 1);
});

test('OneDrive calls survive a parallel request creating the same folder', () => {
  const gas = loadGas(['Router.gs', 'OneDrive.gs']);
  const calls = [];
  const answers = [null, { id: 'I', parentReference: { id: 'F' } }];
  gas.graph_ = (m, p) => { calls.push(m + ' ' + p); return answers.shift(); };
  assert.deepEqual(plain(gas.uploadJpeg_('A/B c', 'x.jpg', [])), { itemId: 'I', folderId: 'F' });
  assert.deepEqual(calls, Array(2).fill('put /me/drive/root:/A/B%20c/x.jpg:/content'));
  calls.length = 0;
  answers.push({ id: 'I', parentReference: { id: 'F' } });
  gas.uploadJpeg_({ id: 'F' }, '_original/x y.jpg', []);
  assert.deepEqual(calls, ['put /me/drive/items/F:/_original/x%20y.jpg:/content']);
  calls.length = 0;
  answers.push(null, null, { id: 'H' });
  assert.equal(gas.ensureFolder_({ id: 'F' }, '_history'), 'H');
  assert.deepEqual(calls, ['get /me/drive/items/F:/_history:', 'post /me/drive/items/F/children', 'get /me/drive/items/F:/_history:']);
});

test('photo sizes: documents keep more detail, small photos are not enlarged', () => {
  const { photoSpec, fitSize } = loadGas(['../web/js/image.js']);
  assert.deepEqual(plain(photoSpec('S2_Doc_1')), { maxEdge: 2400, quality: 0.85 });
  assert.deepEqual(plain(photoSpec('S1_Photo_Yard')), { maxEdge: 1600, quality: 0.8 });
  assert.deepEqual(plain(fitSize(3000, 4000, 1600)), { width: 1200, height: 1600 });
  assert.deepEqual(plain(fitSize(800, 600, 1600)), { width: 800, height: 600 });
});

test('up to 15 documents per step, with one new empty slot after each photo', () => {
  const web = loadGas(['../web/js/ui.js', '../web/js/steps.js', '../web/js/driver-trip.js', '../web/js/driver-home.js']);
  const slots = docs => [...web.tripHTML({ tripId: 'T', status: 'S1', round: 1, company: 'PJW', destCode: 'MRS', plate: '', weightKg: null, steps: [],
    photos: docs.map(n => ({ field: 'S2_Doc_' + n, version: 1, thumbUrl: null })) }).matchAll(/data-shoot="S2_Doc_(\d+)" *\n/g)].map(m => Number(m[1]));
  const upTo = n => Array.from({ length: n }, (_, i) => i + 1);
  assert.deepEqual(slots([]), [1, 2]);
  assert.deepEqual(slots([1, 2, 3]), [1, 2, 3, 4]);
  assert.deepEqual(slots([1, 3]), [1, 2, 3]);
  assert.deepEqual(slots(upTo(15)), upTo(15));
  const { upload, submit } = setup();
  STEP1.forEach(f => upload(f));
  submit(1);
  assert.equal(upload('S2_Doc_15').version, 1);
  assert.equal(codeOf(() => upload('S2_Doc_16')), 'BAD_FIELD');
});

test('the confirm button waits for every required photo, and for running uploads', () => {
  const web = loadGas(['../web/js/ui.js', '../web/js/steps.js', '../web/js/driver-trip.js', '../web/js/driver-home.js']);
  const trip = fields => ({ tripId: 'T', status: 'Planned', round: 1, company: 'PJW', destCode: 'MRS', plate: '', weightKg: null, steps: [],
    photos: fields.map(field => ({ field, version: 1, thumbUrl: null })) });
  const off = t => /data-submit="1" disabled/.test(web.tripHTML(t));
  assert.equal(off(trip(STEP1.slice(1))), true);
  assert.equal(off(trip(STEP1)), false);
  assert.equal(off({ ...trip(STEP1), sending: true }), true);
  assert.doesNotMatch(web.tripHTML(trip(STEP1)), /S2_Photo/); // later steps stay closed
});

test('returned goods: optional, in their own slots, and can be added after step 4 is confirmed', () => {
  const web = loadGas(['../web/js/ui.js', '../web/js/steps.js', '../web/js/driver-trip.js', '../web/js/driver-home.js']);
  const slots = (status, fields) => [...web.tripHTML({ tripId: 'T', status, round: 1, company: 'PJW', destCode: 'MRS', plate: '', weightKg: null, steps: [],
    photos: fields.map(field => ({ field, version: 1, thumbUrl: null })) }).matchAll(/data-shoot="(S4_\w+)" *\n/g)].map(m => m[1]);
  assert.deepEqual(slots('S3', []), ['S4_Photo_Cargo', 'S4_Doc_1', 'S4_Doc_2', 'S4_Photo_Return_1']);
  assert.deepEqual(slots('Done', ['S4_Photo_Cargo', 'S4_Doc_1', 'S4_Photo_Return_1']),
    ['S4_Photo_Cargo', 'S4_Doc_1', 'S4_Doc_2', 'S4_Photo_Return_1', 'S4_Photo_Return_2']);
  const { upload, submit } = setup();
  require('../steps.json').steps.forEach(s => {
    s.fields.filter(f => f.required).forEach(f => upload(f.field));
    submit(s.step);
  });
  assert.equal(upload('S4_Photo_Return_1').version, 1);
  assert.equal(codeOf(() => upload('S4_Photo_Return_6')), 'BAD_FIELD');
});
