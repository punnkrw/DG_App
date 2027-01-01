// OneDrive Personal through Microsoft Graph. Secrets live in Script Properties only.
// The owner links the Microsoft account once: run startOneDriveAuth() in the editor and open the logged link.

const MS_AUTH = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const MS_SCOPE = 'Files.ReadWrite offline_access';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const ROOT_FOLDER = 'DG-Reports';
const LINK_CACHE_SECONDS = 45 * 60;
const AUTH_STATE_MINUTES = 15;
const ALERT_EVERY_HOURS = 6;

function props_() {
  return PropertiesService.getScriptProperties();
}

function requiredProp_(key) {
  const v = props_().getProperty(key);
  if (!v) throw new Error('Script property ' + key + ' is not set');
  return v;
}

function query_(params) {
  return Object.keys(params).map(k => k + '=' + encodeURIComponent(params[k])).join('&');
}

// Run from the editor. Logs a Microsoft sign-in link that works once, within 15 minutes.
function startOneDriveAuth() {
  // Google lets people untick permissions; this asks again for any missing one, such as the email address for alerts.
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  const state = Utilities.getUuid();
  props_().setProperty('MS_AUTH_STATE', state + '|' + (Date.now() + AUTH_STATE_MINUTES * 60000));
  const url = MS_AUTH + '/authorize?' + query_({
    client_id: requiredProp_('MS_CLIENT_ID'),
    response_type: 'code',
    redirect_uri: requiredProp_('MS_REDIRECT_URI'),
    response_mode: 'query',
    scope: MS_SCOPE,
    state: state,
    prompt: 'select_account',
  });
  console.log('เปิดลิงก์นี้ภายใน ' + AUTH_STATE_MINUTES + ' นาที แล้วล็อกอินบัญชี Microsoft ที่เก็บรูป:\n' + url);
  return url;
}

// Microsoft redirects the browser to GET /exec?code=...&state=... Returns a message for the page.
function handleOneDriveCallback_(p) {
  const saved = (props_().getProperty('MS_AUTH_STATE') || '').split('|');
  if (!p.state || p.state !== saved[0]) return 'ลิงก์ไม่ถูกต้อง เริ่มใหม่ด้วย startOneDriveAuth';
  props_().deleteProperty('MS_AUTH_STATE');
  if (Date.now() > Number(saved[1])) return 'ลิงก์หมดอายุ เริ่มใหม่ด้วย startOneDriveAuth';
  if (p.error) return 'Microsoft ปฏิเสธ: ' + p.error + ' ' + (p.error_description || '');
  tokenRequest_({ grant_type: 'authorization_code', code: p.code, redirect_uri: requiredProp_('MS_REDIRECT_URI') });
  props_().deleteProperty('MS_ALERT_AT');
  return 'เชื่อม OneDrive สำเร็จ ปิดหน้านี้ได้';
}

// Exchanges a code or refresh token. Microsoft may rotate the refresh token, so a new one is always saved.
function tokenRequest_(params) {
  const res = UrlFetchApp.fetch(MS_AUTH + '/token', {
    method: 'post',
    payload: Object.assign({
      client_id: requiredProp_('MS_CLIENT_ID'),
      client_secret: requiredProp_('MS_CLIENT_SECRET'),
      scope: MS_SCOPE,
    }, params),
    muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  const body = JSON.parse(res.getContentText() || '{}');
  if (code === 400 || code === 401) {
    const reason = 'Microsoft ปฏิเสธ token (' + (body.error || code) + ')';
    console.error(reason + ' ' + (body.error_description || ''));
    // The owner is at the sign-in page, so show the reason there instead of emailing it.
    if (params.grant_type === 'authorization_code') {
      throw new Error(reason + ' ' + String(body.error_description || '').split(/[\r\n]/)[0]);
    }
    alertStorageAuth_(reason);
    throw storageAuthError_();
  }
  if (code !== 200) throw new Error('Microsoft token endpoint returned ' + code + ': ' + res.getContentText());
  if (body.refresh_token) props_().setProperty('MS_REFRESH_TOKEN', body.refresh_token);
  const ttl = Math.min(21600, body.expires_in - 300);
  if (ttl > 0) CacheService.getScriptCache().put('ms:at', body.access_token, ttl);
  return body.access_token;
}

function accessToken_(forceRefresh) {
  if (!forceRefresh) {
    const hit = CacheService.getScriptCache().get('ms:at');
    if (hit) return hit;
  }
  const refresh = props_().getProperty('MS_REFRESH_TOKEN');
  if (!refresh) {
    alertStorageAuth_('ยังไม่ได้เชื่อม OneDrive');
    throw storageAuthError_();
  }
  return tokenRequest_({ grant_type: 'refresh_token', refresh_token: refresh });
}

function storageAuthError_() {
  return new ApiError('STORAGE_AUTH', 'ระบบเก็บรูปใช้งานไม่ได้ชั่วคราว กรุณาแจ้งแอดมิน');
}

// Emails the script owner, at most once every 6 hours.
function alertStorageAuth_(reason) {
  const last = Number(props_().getProperty('MS_ALERT_AT') || 0);
  if (Date.now() - last < ALERT_EVERY_HOURS * 3600000) return;
  try {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'DG Trip Report: อัปโหลดรูปไม่ได้',
      'ระบบเชื่อม OneDrive ไม่ได้: ' + reason + '\n\n' +
      'วิธีแก้: เปิดโปรเจกต์ Apps Script ของ DG Trip Report > เลือกฟังก์ชัน startOneDriveAuth > Run\n' +
      'แล้วเปิดลิงก์ใน Execution log ภายใน ' + AUTH_STATE_MINUTES + ' นาที และล็อกอินบัญชี Microsoft ที่เก็บรูป');
    props_().setProperty('MS_ALERT_AT', String(Date.now()));
  } catch (err) {
    console.error('ส่งอีเมลแจ้งเตือนไม่ได้: ' + err);
  }
}

// Calls Graph. On 401 it refreshes the access token once and retries.
// opts: { json, bytes, contentType, allow404, allow409 }; an allowed 404 or 409 returns null.
function graph_(method, path, opts) {
  opts = opts || {};
  for (let attempt = 0; attempt < 2; attempt++) {
    const req = { method: method, headers: { Authorization: 'Bearer ' + accessToken_(attempt > 0) }, muteHttpExceptions: true };
    if (opts.json) {
      req.contentType = 'application/json';
      req.payload = JSON.stringify(opts.json);
    } else if (opts.bytes) {
      req.contentType = opts.contentType;
      req.payload = opts.bytes;
    }
    const res = UrlFetchApp.fetch(GRAPH + path, req);
    const code = res.getResponseCode();
    if (code === 401 && attempt === 0) continue;
    if (code === 401) {
      alertStorageAuth_('Graph ตอบ 401');
      throw storageAuthError_();
    }
    if ((code === 404 && opts.allow404) || (code === 409 && opts.allow409)) return null;
    if (code >= 300) throw new Error('Graph ' + method + ' ' + path + ' returned ' + code + ': ' + res.getContentText());
    const text = res.getContentText();
    return text ? JSON.parse(text) : {};
  }
}

// Drive path like 'DG-Reports/2026/11/x.jpg' to the Graph form 'root:/DG-Reports/2026/11/x.jpg:'.
// folder may also be { id } of an existing folder, which keeps working when the plan (and so the path) changes.
// name may include a subfolder: '_original/x.jpg'.
function drivePath_(folder, name) {
  if (folder.id) return '/me/drive/items/' + folder.id + (name ? ':/' + name.split('/').map(encodeURIComponent).join('/') + ':' : '');
  const path = name ? folder + '/' + name : folder;
  return '/me/drive/root:/' + path.split('/').map(encodeURIComponent).join('/') + ':';
}

// trip: { TripID, ServiceDate ('yyyy-MM-dd' or Date), DestCode } -> 'DG-Reports/2026/11/2026-11-04_T20261104-03_MRS'
function tripFolderPath_(trip) {
  const date = trip.ServiceDate instanceof Date
    ? Utilities.formatDate(trip.ServiceDate, 'Asia/Bangkok', 'yyyy-MM-dd')
    : String(trip.ServiceDate);
  return [ROOT_FOLDER, date.slice(0, 4), date.slice(5, 7), date + '_' + trip.TripID + '_' + trip.DestCode].join('/');
}

// Simple upload (< 4 MB). Missing parent folders are created by OneDrive.
// Returns { itemId, folderId }; folderId is the trip folder.
function uploadJpeg_(folder, fileName, bytes) {
  const put = allow409 => graph_('put', drivePath_(folder, fileName) + '/content',
    { bytes: bytes, contentType: 'image/jpeg', allow409: allow409 });
  // 409: a parallel upload was creating the same folder. It exists by the second try.
  const item = put(true) || put(false);
  return { itemId: item.id, folderId: item.parentReference.id };
}

// Moves an existing file into the trip's _history folder under a new name. The item id stays the same.
function moveToHistory_(itemId, folder, newName) {
  const historyId = ensureFolder_(folder, '_history');
  graph_('patch', '/me/drive/items/' + itemId, { json: { parentReference: { id: historyId }, name: newName } });
}

function ensureFolder_(parent, name) {
  const find = allow404 => graph_('get', drivePath_(parent, name), { allow404: allow404 });
  const folder = find(true) || graph_('post', drivePath_(parent) + '/children', {
    json: { name: name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }, allow409: true,
  }) || find(false); // 409: a parallel request created it first
  return folder.id;
}

// Short-lived, pre-authenticated links. Microsoft keeps them valid about an hour; we reuse them for 45 minutes.
function downloadUrl_(itemId) {
  return cachedLink_('dl:' + itemId, () => graph_('get', '/me/drive/items/' + itemId)['@microsoft.graph.downloadUrl']);
}

function thumbnailUrl_(itemId, size) {
  size = size || 'medium';
  return cachedLink_('th:' + size + ':' + itemId, () => graph_('get', '/me/drive/items/' + itemId + '/thumbnails/0/' + size).url);
}

// Thumbnail links for a trip's photos as { itemId: url }. One listing of the trip folder covers every
// photo that is not cached, instead of one Graph call per photo.
function tripThumbnails_(folderId, itemIds) {
  if (!folderId || !itemIds.length) return {};
  const cache = CacheService.getScriptCache();
  const key = id => 'th:medium:' + id;
  const urls = {};
  itemIds.forEach(id => {
    const hit = cache.get(key(id));
    if (hit) urls[id] = hit;
  });
  if (itemIds.some(id => !urls[id])) {
    graph_('get', '/me/drive/items/' + folderId + '/children?$select=id&$expand=thumbnails').value.forEach(item => {
      const set = item.thumbnails && item.thumbnails[0];
      if (itemIds.indexOf(item.id) < 0 || !set || !set.medium) return;
      urls[item.id] = set.medium.url;
      cache.put(key(item.id), set.medium.url, LINK_CACHE_SECONDS);
    });
  }
  return urls;
}

// Thumbnail and full-size links for a trip's photos as { itemId: { thumbUrl, url } }, from one listing of the
// trip folder. No $select here: Graph leaves downloadUrl out of a selected listing.
function tripLinks_(folderId, itemIds) {
  if (!folderId || !itemIds.length) return {};
  const cache = CacheService.getScriptCache();
  const links = {};
  itemIds.forEach(id => { links[id] = { thumbUrl: cache.get('th:medium:' + id), url: cache.get('dl:' + id) }; });
  if (itemIds.some(id => !links[id].thumbUrl || !links[id].url)) {
    graph_('get', '/me/drive/items/' + folderId + '/children?$expand=thumbnails').value.forEach(item => {
      if (!links[item.id]) return;
      const set = item.thumbnails && item.thumbnails[0];
      const fresh = { thumbUrl: set && set.medium ? set.medium.url : null, url: item['@microsoft.graph.downloadUrl'] || null };
      links[item.id] = fresh;
      if (fresh.thumbUrl) cache.put('th:medium:' + item.id, fresh.thumbUrl, LINK_CACHE_SECONDS);
      if (fresh.url) cache.put('dl:' + item.id, fresh.url, LINK_CACHE_SECONDS);
    });
  }
  return links;
}

function cachedLink_(key, fetchUrl) {
  const cache = CacheService.getScriptCache();
  const hit = cache.get(key);
  if (hit) return hit;
  const url = fetchUrl();
  cache.put(key, url, LINK_CACHE_SECONDS);
  return url;
}

// Daily trigger. A forced refresh proves the refresh token still works; failures email the owner.
function healthCheck() {
  accessToken_(true);
  graph_('get', '/me/drive/root:/' + ROOT_FOLDER + ':', { allow404: true });
  console.log('OneDrive OK');
}

// Run from the editor for M2 testing. Uploads a sample image twice (the second moves the first to _history)
// and logs temporary links that open without signing in.
function testOneDrive() {
  const bytes = UrlFetchApp.fetch('https://www.google.com/images/branding/googlelogo/1x/googlelogo_color_272x92dp.png')
    .getBlob().getAs('image/jpeg').getBytes();
  const folder = ROOT_FOLDER + '/_test';
  const first = uploadJpeg_(folder, 'test.jpg', bytes);
  moveToHistory_(first.itemId, folder, 'test_v1_' + Date.now() + '.jpg');
  const second = uploadJpeg_(folder, 'test.jpg', bytes);
  console.log('download: ' + downloadUrl_(second.itemId));
  console.log('thumbnail: ' + thumbnailUrl_(second.itemId));
  console.log('ไฟล์แรกอยู่ใน ' + folder + '/_history');
}
