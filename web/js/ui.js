// Helpers shared by the driver, customer and admin pages.

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const TH_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

// '2026-11-16' -> 'จันทร์ 16 พ.ย. 2569'. Uses the date as written, whatever the phone's time zone.
function thaiDate(ymd, withYear = true) {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${TH_DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${TH_MONTHS[m - 1]}${withYear ? ` ${y + 543}` : ''}`;
}

// Puts the company bar and page title above <main id="view">, and the company footer below it.
function mountShell(title, subtitle = '') {
  const view = document.getElementById('view');
  view.insertAdjacentHTML('beforebegin', `
    <header class="appbar"><span class="brand">Defying Gravity <small>Co., Ltd.</small></span></header>
    <div class="large-title"></div>`);
  setTitle(title, subtitle);
  view.insertAdjacentHTML('afterend', `
    <footer class="org">
      <span class="org-n">DG-STARS</span>
      <span class="title-m">Defying Gravity Co., Ltd.</span>
      <a class="body-m" href="mailto:dg.fyinggravity@gmail.com"><span class="ms sm" aria-hidden="true">mail</span>dg.fyinggravity@gmail.com</a>
      <span class="body-m muted">377/119 ม.13 ต.วัดไทรย์ อ.เมืองนครสวรรค์ จ.นครสวรรค์ 60000</span>
    </footer>`);
}

function setTitle(title, subtitle = '') {
  document.querySelector('.large-title').innerHTML =
    `<h1 class="headline-m">${esc(title)}</h1>${subtitle ? `<p class="body-m">${esc(subtitle)}</p>` : ''}`;
}
