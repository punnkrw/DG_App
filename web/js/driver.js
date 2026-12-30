// Driver page: sign in with LINE, register, wait for approval.
const view = document.getElementById('view');
const ROLE = 'พนักงานขับรถขนส่งสินค้า · Cold Chain Delivery Driver';
const RELOGIN_KEY = 'dg-relogin';

const api = (action, params) => callApi(action, { idToken: liff.getIDToken() }, params);

function showMe(me) {
  if (!me.driver) showRegister(me);
  else if (me.driver.status === 'Active') showHome(me);
  else if (me.driver.status === 'Inactive') showNotice(me, 'block', 'ปิดการใช้งาน', 'รหัสนี้ถูกปิดการใช้งาน ถ้าต้องการใช้ต่อกรุณาแจ้งแอดมิน');
  else showNotice(me, 'hourglass_top', 'รอแอดมินอนุมัติ', 'ส่งคำขอแล้ว เมื่อแอดมินอนุมัติ เปิดเมนูนี้จาก LINE อีกครั้ง หรือกดตรวจสอบด้านล่าง ถ้าเลือกชื่อผิดให้แจ้งแอดมิน');
}

function showRegister(me, error = '') {
  setTitle('ลงทะเบียนครั้งแรก', ROLE);
  // The admin needs this id to add someone to the Admins sheet.
  const account = `<details class="account body-m muted"><summary>บัญชี LINE ของคุณ</summary>${esc(me.lineName)}<br>LINE userId: ${esc(me.userId)}</details>`;
  if (!me.choices.length) {
    view.innerHTML = `<div class="card"><h2 class="title-l">ยังไม่มีชื่อให้เลือก</h2>
      <p>กรุณาแจ้งแอดมินให้เพิ่มชื่อและรหัสของคุณก่อน</p></div>${account}`;
    return;
  }
  view.innerHTML = `<form>
      <fieldset class="card reg"><legend class="title-m">เลือกชื่อของคุณ แล้วรอแอดมินอนุมัติ</legend>
        ${me.choices.map(d => `<label class="reg-row"><input type="radio" name="driver" value="${esc(d.driverCode)}" required>
          <span><span class="title-m">${esc(d.name)}</span><span class="body-m muted">${esc(d.driverCode)}</span></span></label>`).join('')}
      </fieldset>
      <p class="error" role="alert">${esc(error)}</p>
      <button class="btn btn-confirm btn-wide" disabled>ส่งคำขอลงทะเบียน</button>
    </form>${account}`;
  const form = view.querySelector('form');
  const button = form.querySelector('button');
  form.addEventListener('change', () => { button.disabled = false; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const driverCode = new FormData(form).get('driver');
    button.disabled = true;
    button.textContent = 'กำลังส่ง…';
    try {
      showMe(await api('driver.register', { driverCode }));
    } catch (err) {
      if (relogin(err)) return;
      // Someone may have taken the name meanwhile, so show the current list with the reason.
      const latest = await api('driver.me').catch(() => me);
      if (latest.driver) showMe(latest);
      else showRegister(latest, err.message);
    }
  });
}

function showNotice(me, icon, title, text) {
  setTitle('ลงทะเบียน', ROLE);
  view.innerHTML = `<div class="card notice"><span class="ms blob" aria-hidden="true">${icon}</span>
    <h2 class="title-l">${title}</h2>
    <p class="title-m">${esc(me.driver.name)} · ${esc(me.driver.driverCode)}</p>
    <p class="muted">${text}</p>
    <button class="btn btn-tonal" id="recheck"><span class="ms sm" aria-hidden="true">refresh</span>ตรวจสอบอีกครั้ง</button></div>`;
  document.getElementById('recheck').addEventListener('click', load);
}

// Placeholder until the plan and trip tabs are built (tasks 3.3 and 3.3a).
function showHome(me) {
  setTitle('พนักงานขับรถขนส่งสินค้า', 'Cold Chain Delivery Driver');
  view.innerHTML = `<div class="card"><h2 class="title-l">สวัสดี ${esc(me.driver.name)}</h2>
    <p>รหัสพนักงาน ${esc(me.driver.driverCode)} <span class="chip chip-success">ใช้งานได้</span></p></div>`;
}

// An ID token lasts about an hour. Outside LINE we can sign in again, once; inside LINE the driver reopens the page.
function relogin(err) {
  if (err.code !== 'AUTH_INVALID' || liff.isInClient() || sessionStorage.getItem(RELOGIN_KEY)) return false;
  sessionStorage.setItem(RELOGIN_KEY, '1');
  liff.logout();
  liff.login({ redirectUri: location.href });
  return true;
}

async function load() {
  view.innerHTML = '<p class="muted" role="status">กำลังโหลด…</p>';
  try {
    const me = await api('driver.me');
    sessionStorage.removeItem(RELOGIN_KEY);
    showMe(me);
  } catch (err) {
    if (!relogin(err)) showError(err, load);
  }
}

function showError(err, retry) {
  view.innerHTML = `<div class="card"><p class="error" role="alert">${esc(err.message || err)}</p>
    <button class="btn btn-tonal" id="retry">ลองใหม่</button></div>`;
  document.getElementById('retry').addEventListener('click', retry);
}

async function start() {
  try {
    await liff.init({ liffId: CONFIG.LIFF_ID });
  } catch (err) {
    showError(err, () => location.reload());
    return;
  }
  if (liff.isLoggedIn()) load();
  else liff.login();
}

mountShell('พนักงานขับรถขนส่งสินค้า', 'Cold Chain Delivery Driver');
start();
