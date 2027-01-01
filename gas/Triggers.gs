// Row colour for a driver with two trips in one round.
const CONFLICT_COLOR = '#f4cccc';

// Run once from the Apps Script editor. Re-running replaces the existing triggers.
function installTriggers() {
  ScriptApp.getProjectTriggers()
    .filter(t => ['onTripsEdit', 'healthCheck'].indexOf(t.getHandlerFunction()) >= 0)
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('onTripsEdit').forSpreadsheet(ss_()).onEdit().create();
  ScriptApp.newTrigger('healthCheck').timeBased().everyDays(1).atHour(6).create();
}

// Installable onEdit. Script writes do not fire onEdit, so this does not loop.
function onTripsEdit(e) {
  if (e.range.getSheet().getName() !== 'Trips') return;
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    recalcTrips_(e.range.getRow(), e.range.getLastRow());
  } finally {
    lock.releaseLock();
  }
}

// Recomputes the system columns for every trip, because a change to one row can create
// or clear a round conflict on another. Assigns a TripID once to new rows and stamps UpdatedAt on edited rows.
function recalcTrips_(firstEdited, lastEdited) {
  const sheet = ss_().getSheetByName('Trips');
  const n = sheet.getLastRow() - 1;
  if (n < 1) return;
  const H = SCHEMA.Trips;
  const col = h => H.indexOf(h) + 1;

  // Display values give dates as yyyy-MM-dd and times as typed, without Date timezone quirks.
  const rows = sheet.getRange(2, 1, n, H.length).getDisplayValues()
    .map(v => Object.fromEntries(H.map((h, i) => [h, v[i].trim()])));
  const derived = deriveTrips(rows, configValue_('NightCutoff', '18:00'), configValue_('DayStart', '06:00'));

  const ids = rows.map(r => r.TripID);
  rows.forEach((r, i) => {
    if (r.TripID || !r.ServiceDate || !/^\d{4}-\d{2}-\d{2}$/.test(r.ServiceDate)) return;
    ids[i] = nextTripId(r.ServiceDate, ids);
    sheet.getRange(i + 2, col('TripID')).setValue(ids[i]);
  });

  // Company is typed by the admin and never written here.
  // Round, ScheduledAt and BillingPeriod, Status are adjacent column pairs in SCHEMA.
  sheet.getRange(2, col('Round'), n, 2)
    .setValues(derived.map(d => [d.Round, d.ScheduledAt ? bangkokDate_(d.ScheduledAt) : '']));
  // Pasting or clearing formats in the sheet can drop this column's format, so every edit puts it back.
  sheet.getRange(2, col('ScheduledAt'), n, 1).setNumberFormat(SCHEDULED_AT_FORMAT);
  sheet.getRange(2, col('BillingPeriod'), n, 2)
    .setValues(derived.map(d => [d.BillingPeriod, d.Status]));
  markConflicts_(sheet.getRange(2, 1, n, H.length), derived);

  const from = Math.max(firstEdited, 2);
  const to = Math.min(lastEdited, n + 1);
  if (to >= from) {
    const now = new Date();
    sheet.getRange(from, col('UpdatedAt'), to - from + 1, 1)
      .setValues(rows.slice(from - 2, to - 1).map(r => [r.ServiceDate || r.TripID ? now : '']));
  }
}

// Colours only uncoloured cells and clears only its own colour, so colours the admin set are kept.
function markConflicts_(range, derived) {
  const before = range.getBackgrounds();
  const after = before.map((row, i) => row.map(c => {
    if (derived[i].Conflict) return c === '#ffffff' ? CONFLICT_COLOR : c;
    return c === CONFLICT_COLOR ? '#ffffff' : c;
  }));
  if (JSON.stringify(after) !== JSON.stringify(before)) range.setBackgrounds(after);
}

// 'yyyy-MM-dd HH:mm' in Bangkok time to a Date.
function bangkokDate_(s) {
  return new Date(s.replace(' ', 'T') + ':00+07:00');
}
