const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');

const { scheduledAt, billingPeriod, roundFor, roundConflicts, nextTripId, deriveTrips } = loadGas(['Calc.gs']);

test('scheduledAt: plan times from 18:00 move to the day before the plan block', () => {
  assert.equal(scheduledAt('2026-11-04', '18:00', '18:00'), '2026-11-03 18:00');
  assert.equal(scheduledAt('2026-11-04', '22:00', '18:00'), '2026-11-03 22:00');
  assert.equal(scheduledAt('2026-11-04', '17:59', '18:00'), '2026-11-04 17:59');
  assert.equal(scheduledAt('2026-11-04', '14:00', '18:00'), '2026-11-04 14:00');
  assert.equal(scheduledAt('2026-11-04', '0:00', '18:00'), '2026-11-04 00:00');
});

test('scheduledAt: crosses month, year and leap day', () => {
  assert.equal(scheduledAt('2026-12-01', '22:00', '18:00'), '2026-11-30 22:00');
  assert.equal(scheduledAt('2027-01-01', '22:00', '18:00'), '2026-12-31 22:00');
  assert.equal(scheduledAt('2028-03-01', '22:00', '18:00'), '2028-02-29 22:00');
});

test('scheduledAt: rejects bad input', () => {
  assert.throws(() => scheduledAt('4/11/2026', '22:00', '18:00'));
  assert.throws(() => scheduledAt('2026-11-04', '25:00', '18:00'));
});

test('billingPeriod: 1-15 is A, 16-end is B', () => {
  assert.equal(billingPeriod('2026-11-01'), '2026-11-A');
  assert.equal(billingPeriod('2026-11-15'), '2026-11-A');
  assert.equal(billingPeriod('2026-11-16'), '2026-11-B');
  assert.equal(billingPeriod('2026-11-30'), '2026-11-B');
  assert.equal(billingPeriod('2026-12-31'), '2026-12-B');
  assert.equal(billingPeriod('2028-02-29'), '2028-02-B');
});

test('billingPeriod: night trip follows its plan block, not the run date', () => {
  const at = scheduledAt('2026-11-16', '22:00', '18:00');
  assert.equal(at, '2026-11-15 22:00');
  assert.equal(billingPeriod('2026-11-16'), '2026-11-B');
});

test('roundFor: 18:00-06:00 is round 1, 06:00-18:00 is round 2', () => {
  const round = t => roundFor(t, '18:00', '06:00');
  assert.deepEqual(['18:00', '22:00', '0:00', '04:00', '05:59'].map(round), [1, 1, 1, 1, 1]);
  assert.deepEqual(['06:00', '10:00', '14:00', '17:59'].map(round), [2, 2, 2, 2]);
});

test('roundConflicts: same driver, plan block and round', () => {
  const t = (DriverCode, Round, ServiceDate = '2026-11-04') => ({ DriverCode, Round, ServiceDate });
  const flags = trips => [...roundConflicts(trips)];
  assert.deepEqual(flags([t('D1', 1), t('D1', 1), t('D1', 2), t('D2', 1)]), [true, true, false, false]);
  assert.deepEqual(flags([t('D1', 1), t('D1', 1, '2026-11-05')]), [false, false]);
  assert.deepEqual(flags([t('', 1), t('', 1), t('D1', ''), t('D1', '')]), [false, false, false, false]);
});

test('nextTripId: numbers trips per ServiceDate', () => {
  assert.equal(nextTripId('2026-11-04', []), 'T20261104-01');
  assert.equal(nextTripId('2026-11-04', ['T20261104-01', 'T20261104-03', 'T20261105-07', '']), 'T20261104-04');
});

test('deriveTrips: fills system columns and tolerates incomplete rows', () => {
  const rows = [
    { ServiceDate: '2026-11-16', PlanTime: '22:00', DriverCode: 'D1', Status: '' },
    { ServiceDate: '2026-11-16', PlanTime: '06:00', DriverCode: 'D1', Status: 'S2' },
    { ServiceDate: '2026-11-16', PlanTime: '04:00', DriverCode: 'D1', Status: 'Cancelled' },
    { ServiceDate: '2026-11-16', PlanTime: 'soon', DriverCode: 'D1', Status: '' },
    { ServiceDate: '', PlanTime: '', DriverCode: '', Status: '' },
  ];
  assert.deepEqual(JSON.parse(JSON.stringify(deriveTrips(rows, '18:00', '06:00'))), [
    { ScheduledAt: '2026-11-15 22:00', BillingPeriod: '2026-11-B', Status: 'Planned', Round: 1, Conflict: false },
    { ScheduledAt: '2026-11-16 06:00', BillingPeriod: '2026-11-B', Status: 'S2', Round: 2, Conflict: false },
    { ScheduledAt: '2026-11-16 04:00', BillingPeriod: '2026-11-B', Status: 'Cancelled', Round: '', Conflict: false },
    { ScheduledAt: '', BillingPeriod: '2026-11-B', Status: 'Planned', Round: '', Conflict: false },
    { ScheduledAt: '', BillingPeriod: '', Status: '', Round: '', Conflict: false },
  ]);
});
