// Minimal in-memory SpreadsheetApp for tests. Cells hold raw values; display values are String(value)
// except Dates, shown as yyyy-MM-dd HH:mm in UTC+7.
function display(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    const d = new Date(v.getTime() + 7 * 3600 * 1000).toISOString();
    return d.slice(0, 10) + ' ' + d.slice(11, 16);
  }
  return v === undefined || v === null ? '' : String(v);
}

class FakeSheet {
  constructor(name, rows) {
    this.name = name;
    this.rows = rows.map(r => r.slice());
    this.colors = {};
    this.rules = {};
    this.notes = {};
    this.formats = {};
  }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(0, ...this.rows.map(r => r.length)); }
  getMaxRows() { return Math.max(10, this.rows.length); }
  setFrozenRows() {}
  insertColumnBefore(c) { this.rows.forEach(r => { while (r.length < c - 1) r.push(''); r.splice(c - 1, 0, ''); }); }
  moveColumns(range, dest) { // only moves left
    this.rows.forEach(r => { while (r.length < range.col) r.push(''); r.splice(dest - 1, 0, r.splice(range.col - 1, 1)[0]); });
  }
  cell(r, c) { return (this.rows[r - 1] || [])[c - 1]; }
  getRange(row, col, nr = 1, nc = 1) {
    const sheet = this;
    const grid = fn => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => fn(sheet.cell(row + i, col + j))));
    return {
      col,
      setFontWeight() { return this; },
      setNumberFormat(f) { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) sheet.formats[(row + i) + ',' + (col + j)] = f; return this; },
      clearDataValidations() { return this; },
      setDataValidation(rule) { sheet.rules[(sheet.rows[0] || [])[col - 1]] = rule; return this; },
      getBackgrounds: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) =>
        sheet.colors[(row + i) + ',' + (col + j)] || '#ffffff')),
      setBackgrounds(v) { v.forEach((r, i) => r.forEach((c, j) => { sheet.colors[(row + i) + ',' + (col + j)] = c; })); return this; },
      getValues: () => grid(v => (v === undefined ? '' : v)),
      getDisplayValues: () => grid(display),
      setValues(values) {
        values.forEach((vals, i) => vals.forEach((v, j) => {
          const r = row + i - 1;
          while (sheet.rows.length <= r) sheet.rows.push([]);
          sheet.rows[r][col + j - 1] = v;
        }));
        return this;
      },
      setValue(v) { return this.setValues([[v]]); },
      getCell: (r, c) => sheet.getRange(row + r - 1, col + c - 1),
      setNote(v) { sheet.notes[row + ',' + col] = v; return this; },
      getSheet: () => sheet,
      getRow: () => row,
      getLastRow: () => row + nr - 1,
    };
  }
  getDataRange() {
    const width = Math.max(0, ...this.rows.map(r => r.length));
    return this.getRange(1, 1, this.rows.length, width);
  }
}

module.exports = function fakeSpreadsheetApp(sheets) {
  const byName = Object.fromEntries(Object.entries(sheets).map(([n, rows]) => [n, new FakeSheet(n, rows)]));
  const ss = {
    getSheetByName: n => byName[n] || null,
    insertSheet: n => (byName[n] = new FakeSheet(n, [])),
    getSheets: () => Object.values(byName),
    setSpreadsheetTimeZone() {},
  };
  // Each builder method records its name and arguments, e.g. { requireCheckbox: [] }.
  const newDataValidation = () => {
    const rule = {};
    const builder = new Proxy({}, { get: (_, m) => (...args) => (m === 'build' ? rule : (rule[m] = args, builder)) });
    return builder;
  };
  return { getActive: () => ss, flush() {}, newDataValidation, sheets: byName };
};
