const test = require('node:test');
const assert = require('node:assert/strict');
const loadGas = require('./load-gas');

const { esc, thaiDate } = loadGas(['../web/js/ui.js']);

test('thaiDate shows the weekday, short month and Buddhist year', () => {
  assert.equal(thaiDate('2026-11-16'), 'จันทร์ 16 พ.ย. 2569');
  assert.equal(thaiDate('2027-01-01'), 'ศุกร์ 1 ม.ค. 2570');
});

test('esc makes text safe to put in HTML', () => {
  assert.equal(esc(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
});
