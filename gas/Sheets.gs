// Sheet schema and one-time setup. The script is bound to the DG Trip Report spreadsheet.

const SCHEMA = {
  Trips: ['TripID', 'ServiceDate', 'PlanTime', 'Round', 'ScheduledAt', 'DestCode', 'Plate', 'DriverCode',
    'PlannedWeightKg', 'Company', 'BillingPeriod', 'Status', 'FolderItemId', 'Note', 'UpdatedAt'],
  Drivers: ['DriverCode', 'Name', 'LineUserId', 'Status', 'RegisteredAt', 'PhotoItemId', 'Reserve'],
  Admins: ['LineUserId', 'Name'],
  Destinations: ['DestCode', 'Chain', 'Branch', 'DestName', 'Color', 'Active'],
  Trucks: ['Plate', 'Active'],
  Steps: ['TripID', 'Step', 'SubmittedAt', 'SubmittedBy'],
  Photos: ['TripID', 'Field', 'ItemId', 'FileName', 'UploadedAt', 'UploadedBy', 'Version'],
  EditLog: ['Timestamp', 'Actor', 'Source', 'TripID', 'Field', 'OldValue', 'NewValue'],
  Customers: ['CustomerID', 'CustomerName', 'Companies', 'Active'],
  Config: ['Key', 'Value'],
};

// Header changes setupSheets may apply to a sheet that already has data. Dropped columns are kept
// to the right of the schema columns, so nothing typed there is lost.
const SCHEMA_CHANGES = {
  Drivers: { added: ['PhotoItemId', 'Reserve'], dropped: [] },
  Destinations: { added: ['Chain', 'Branch'], dropped: ['Company'] },
};

const CONFIG_DEFAULTS = [['NightCutoff', '18:00'], ['DayStart', '06:00'], ['CustomerLookbackDays', 31]];
// The pages read ScheduledAt as displayed, so its format is part of the data.
const SCHEDULED_AT_FORMAT = 'yyyy-mm-dd hh:mm';
const COMPANIES = ['PJW', 'PSF'];
const DRIVER_STATUSES = ['Pending', 'Active', 'Inactive'];

function tripStatuses_() {
  return ['Planned'].concat(STEPS.map(s => s.status), ['Cancelled']);
}

function ss_() {
  return SpreadsheetApp.getActive();
}

// All data rows of a sheet as objects keyed by the SCHEMA headers.
function readRows_(sheetName) {
  return keyRows_(sheetName, ss_().getSheetByName(sheetName).getDataRange().getValues());
}

// The same as shown in the sheet: dates as yyyy-MM-dd and times as typed, without Date timezone quirks.
function readDisplayRows_(sheetName) {
  return keyRows_(sheetName, ss_().getSheetByName(sheetName).getDataRange().getDisplayValues()
    .map(row => row.map(v => v.trim())));
}

function keyRows_(sheetName, values) {
  return values.slice(1)
    .map(v => Object.fromEntries(SCHEMA[sheetName].map((h, i) => [h, v[i] === undefined ? '' : v[i]])));
}

function appendRow_(sheetName, record) {
  const sheet = ss_().getSheetByName(sheetName);
  const values = SCHEMA[sheetName].map(h => (record[h] === undefined ? '' : record[h]));
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, values.length).setValues([values]);
}

// Writes only the given columns of one row, e.g. updateRow_('Trips', 5, { Status: 'S1' }).
function updateRow_(sheetName, row, changes) {
  const sheet = ss_().getSheetByName(sheetName);
  Object.keys(changes).forEach(h => sheet.getRange(row, SCHEMA[sheetName].indexOf(h) + 1).setValue(changes[h]));
}

function configValue_(key, fallback) {
  const row = readRows_('Config').find(r => r.Key === key);
  return row && row.Value !== '' ? String(row.Value) : fallback;
}

// Runs fn while holding the script lock. Keep slow work such as uploads outside it.
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new ApiError('BUSY', 'ระบบกำลังยุ่ง กรุณาลองใหม่');
  try {
    const result = fn();
    SpreadsheetApp.flush(); // so the next lock holder reads what was written
    return result;
  } finally {
    lock.releaseLock();
  }
}

// Run once from the Apps Script editor. Safe to re-run: existing sheets and data are kept.
function setupSheets() {
  const ss = ss_();
  ss.setSpreadsheetTimeZone('Asia/Bangkok');
  Object.keys(SCHEMA).forEach(name => {
    const headers = SCHEMA[name];
    const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      sheet.setFrozenRows(1);
    } else {
      alignHeaders_(sheet, headers);
    }
  });

  // Plain text keeps '22:00' as typed instead of turning it into a time value.
  textColumn_('Trips', 'PlanTime');
  textColumn_('Config', 'Value');
  dateColumn_('Trips', 'ServiceDate');
  columnRange_('Trips', 'ScheduledAt').setNumberFormat(SCHEDULED_AT_FORMAT);
  columnRange_('Trips', 'UpdatedAt').setNumberFormat('yyyy-mm-dd hh:mm:ss');
  columnRange_('Drivers', 'RegisteredAt').setNumberFormat('yyyy-mm-dd hh:mm');

  listFromSheet_('Trips', 'DestCode', 'Destinations', 'DestCode');
  listFromSheet_('Trips', 'Plate', 'Trucks', 'Plate');
  listFromSheet_('Trips', 'DriverCode', 'Drivers', 'DriverCode');
  listOf_('Trips', 'Status', tripStatuses_());
  listOf_('Trips', 'Company', COMPANIES);
  listOf_('Drivers', 'Status', DRIVER_STATUSES);
  checkbox_('Destinations', 'Active');
  checkbox_('Trucks', 'Active');
  checkbox_('Drivers', 'Reserve');
  checkbox_('Customers', 'Active');

  // Existing values are kept, so a sheet made before 2026-12-26 needs NightCutoff changed by hand.
  const config = ss.getSheetByName('Config');
  const keys = readRows_('Config').map(r => r.Key);
  CONFIG_DEFAULTS.filter(d => keys.indexOf(d[0]) < 0)
    .forEach(d => config.getRange(config.getLastRow() + 1, 1, 1, 2).setValues([d]));
  if (configValue_('NightCutoff', '') !== '18:00') {
    console.warn('Config NightCutoff = ' + configValue_('NightCutoff', '') + ' กฎปัจจุบันคือ 18:00 กรุณาแก้ในชีต Config');
  }

  const blank = ss.getSheetByName('Sheet1') || ss.getSheetByName('ชีต1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
}

// Adds and moves whole columns so row 1 starts with the schema headers. Any difference that is not
// listed in SCHEMA_CHANGES (e.g. a renamed header) stops the setup before anything is changed.
function alignHeaders_(sheet, headers) {
  const name = sheet.getName();
  const current = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), headers.length)).getValues()[0].map(String);
  if (headers.every((h, i) => current[i] === h)) return;

  const allowed = SCHEMA_CHANGES[name] || { added: [], dropped: [] };
  const missing = headers.filter(h => current.indexOf(h) < 0);
  const extra = current.filter(h => h !== '' && headers.indexOf(h) < 0);
  if (missing.some(h => allowed.added.indexOf(h) < 0) || extra.some(h => allowed.dropped.indexOf(h) < 0)) {
    throw new Error('Header ของชีต ' + name + ' ไม่ตรง schema: ' + current.join(', '));
  }

  headers.forEach((h, i) => {
    const at = current.indexOf(h);
    if (at === i) return;
    if (at > i) {
      sheet.moveColumns(sheet.getRange(1, at + 1, sheet.getMaxRows(), 1), i + 1);
      current.splice(i, 0, current.splice(at, 1)[0]);
      return;
    }
    if (current[i]) {
      sheet.insertColumnBefore(i + 1);
      // A new column copies its neighbour's dropdown, which would reject the new values.
      sheet.getRange(1, i + 1, sheet.getMaxRows(), 1).clearDataValidations();
      current.splice(i, 0, h);
    } else {
      current[i] = h;
    }
    sheet.getRange(1, i + 1).setValue(h).setFontWeight('bold');
  });
}

// Rows 2..max of one column.
function columnRange_(sheetName, header) {
  const sheet = ss_().getSheetByName(sheetName);
  const col = SCHEMA[sheetName].indexOf(header) + 1;
  return sheet.getRange(2, col, sheet.getMaxRows() - 1, 1);
}

function setRule_(sheetName, header, rule) {
  columnRange_(sheetName, header).setDataValidation(rule.setAllowInvalid(false).build());
}

function listOf_(sheetName, header, values) {
  setRule_(sheetName, header, SpreadsheetApp.newDataValidation().requireValueInList(values, true));
}

function listFromSheet_(sheetName, header, sourceSheet, sourceHeader) {
  const source = columnRange_(sourceSheet, sourceHeader);
  setRule_(sheetName, header, SpreadsheetApp.newDataValidation().requireValueInRange(source, true));
}

// Not insertCheckboxes(): that resets every cell to false, which would untick real data on a re-run.
function checkbox_(sheetName, header) {
  setRule_(sheetName, header, SpreadsheetApp.newDataValidation().requireCheckbox());
}

function dateColumn_(sheetName, header) {
  setRule_(sheetName, header, SpreadsheetApp.newDataValidation().requireDate());
  columnRange_(sheetName, header).setNumberFormat('yyyy-mm-dd');
}

function textColumn_(sheetName, header) {
  columnRange_(sheetName, header).setNumberFormat('@');
}
