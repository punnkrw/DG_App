const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');
const fakeSpreadsheetApp = require('./fake-sheets');

function setup(sheets) {
  const app = fakeSpreadsheetApp(sheets);
  const warnings = [];
  const gas = loadGas(['Steps.gs', 'Sheets.gs'], { SpreadsheetApp: app, console: { warn: m => warnings.push(m) } });
  return { app, gas, warnings };
}

test('setupSheets builds all 10 sheets and defaults in an empty spreadsheet', () => {
  const { app, gas, warnings } = setup({});
  gas.setupSheets();
  assert.equal(Object.keys(app.sheets).length, 10);
  assert.deepEqual(app.sheets.Customers.rows[0], ['CustomerID', 'CustomerName', 'Companies', 'Active']);
  assert.deepEqual(app.sheets.Config.rows.slice(1), [['NightCutoff', '18:00'], ['DayStart', '06:00'], ['CustomerLookbackDays', 31]]);
  assert.deepEqual([...app.sheets.Trips.rules.Company.requireValueInList[0]], ['PJW', 'PSF']);
  assert.deepEqual(warnings, []);
});

test('setupSheets upgrades the old layout without losing data, and is safe to run twice', () => {
  const { app, gas, warnings } = setup({
    Drivers: [['DriverCode', 'Name', 'LineUserId', 'Status', 'RegisteredAt'], ['D1', 'A', 'U1', 'Active', '']],
    Destinations: [['DestCode', 'DestName', 'Company', 'Color', 'Active'], ['AAA', 'Branch A', 'PJW', '#ff0000', true]],
    Config: [['Key', 'Value'], ['NightCutoff', '14:00'], ['CustomerLookbackDays', 31]],
  });
  for (let run = 0; run < 2; run++) {
    gas.setupSheets();
    assert.deepEqual(app.sheets.Destinations.rows, [
      ['DestCode', 'Chain', 'Branch', 'DestName', 'Color', 'Active', 'Company'],
      ['AAA', '', '', 'Branch A', '#ff0000', true, 'PJW'],
    ]);
    assert.deepEqual(app.sheets.Drivers.rows[0], ['DriverCode', 'Name', 'LineUserId', 'Status', 'RegisteredAt', 'PhotoItemId', 'Reserve']);
    assert.deepEqual(app.sheets.Drivers.rows[1].slice(0, 4), ['D1', 'A', 'U1', 'Active']);
    assert.deepEqual(app.sheets.Config.rows.slice(1), [['NightCutoff', '14:00'], ['CustomerLookbackDays', 31], ['DayStart', '06:00']]);
  }
  assert.equal(warnings.length, 2);
});

test('an unexpected header stops the setup and changes nothing', () => {
  const rows = [['DestCode', 'Typo', 'Company', 'Color', 'Active'], ['AAA', 'Branch A', 'PJW', '', true]];
  const { app, gas } = setup({ Destinations: rows });
  assert.throws(() => gas.setupSheets(), /Destinations/);
  assert.deepEqual(app.sheets.Destinations.rows, rows);
});
