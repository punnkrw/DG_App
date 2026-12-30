// Pure calculations for Trips columns. No Apps Script services here, so tests can run in Node.
// Dates are 'yyyy-MM-dd' strings and times are 'HH:mm' strings, all in Asia/Bangkok.

function parseDate_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) throw new Error('Bad date: ' + s);
  return { y: +m[1], mo: +m[2], d: +m[3] };
}

function normTime_(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s).trim());
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('Bad time: ' + s);
  return m[1].padStart(2, '0') + ':' + m[2];
}

function pad2_(n) {
  return String(n).padStart(2, '0');
}

// '2026-11-30' + 1 -> '2026-12-01'.
function addDays(date, n) {
  const { y, mo, d } = parseDate_(date);
  return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10);
}

// Plan times at or after the cutoff belong to the night before the plan block.
function scheduledAt(serviceDate, planTime, nightCutoff) {
  const t = normTime_(planTime);
  return addDays(serviceDate, t >= normTime_(nightCutoff) ? -1 : 0) + ' ' + t;
}

// Whether a driver may open their own trip: from 24 hours before ScheduledAt until it is Done, and for
// 24 hours after ScheduledAt once Done. A trip already under way stays open even if its plan is moved.
// at and now are 'yyyy-MM-dd HH:mm'. A trip without a valid plan time cannot be opened.
function driverCanOpen(at, status, now) {
  if (!at || status === 'Cancelled') return false;
  const shift = n => addDays(now.slice(0, 10), n) + now.slice(10);
  if (status === 'Done') return at >= shift(-1);
  return status !== 'Planned' || at <= shift(1);
}

function billingPeriod(serviceDate) {
  const { y, mo, d } = parseDate_(serviceDate);
  return y + '-' + pad2_(mo) + '-' + (d <= 15 ? 'A' : 'B');
}

// Round by time of day: 1 = night (cutoff the day before, until dayStart), 2 = day (dayStart until cutoff).
function roundFor(planTime, nightCutoff, dayStart) {
  const t = normTime_(planTime);
  return t >= normTime_(nightCutoff) || t < normTime_(dayStart) ? 1 : 2;
}

// trips: [{ ServiceDate, DriverCode, Round }]. True for every trip that shares its driver, plan block
// and round with another trip. Trips without a driver or round (e.g. cancelled) never conflict.
function roundConflicts(trips) {
  const keys = trips.map(t => (t.DriverCode && t.Round ? [t.ServiceDate, t.DriverCode, t.Round].join('|') : ''));
  return keys.map((k, i) => k !== '' && keys.some((other, j) => j !== i && other === k));
}

// Next free TripID for a ServiceDate, e.g. T20261104-03. existingIds may hold any dates.
function nextTripId(serviceDate, existingIds) {
  const prefix = 'T' + serviceDate.replace(/-/g, '') + '-';
  const max = existingIds
    .filter(id => String(id).startsWith(prefix))
    .reduce((m, id) => Math.max(m, parseInt(String(id).slice(prefix.length), 10) || 0), 0);
  return prefix + pad2_(max + 1);
}

// rows: [{ ServiceDate, PlanTime, DriverCode, Status }] with ServiceDate 'yyyy-MM-dd' and PlanTime 'HH:mm'
// (either may be ''). Returns the system columns for each row in input order, plus Conflict.
// Rows with a bad date or time get blank ScheduledAt and no Round instead of failing the whole sheet.
function deriveTrips(rows, nightCutoff, dayStart) {
  const derived = rows.map(r => {
    let at = '';
    let period = '';
    try { at = scheduledAt(r.ServiceDate, r.PlanTime, nightCutoff); } catch (err) { /* left blank */ }
    try { period = billingPeriod(r.ServiceDate); } catch (err) { /* left blank */ }
    const status = r.Status || (r.ServiceDate ? 'Planned' : '');
    return {
      ScheduledAt: at,
      BillingPeriod: period,
      Status: status,
      Round: at && status !== 'Cancelled' ? roundFor(r.PlanTime, nightCutoff, dayStart) : '',
    };
  });
  const conflicts = roundConflicts(rows.map((r, i) => ({
    ServiceDate: r.ServiceDate, DriverCode: r.DriverCode, Round: derived[i].Round,
  })));
  derived.forEach((d, i) => { d.Conflict = conflicts[i]; });
  return derived;
}
