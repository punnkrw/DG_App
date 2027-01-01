// Customer page actions. The caller is whoever holds the link, so the token is checked on every request
// and only what the customer may see is sent: confirmed steps, latest photos, never LINE ids.

const CUSTOMER_PAGE_URL = 'https://punnkrw.github.io/DG_App/customer.html';
const MIN_TOKEN_LENGTH = 32;
const LOOKBACK_DAYS = 31;
const GPS_TRIP_HOURS = 24;

function customerTokenKey_(row) {
  return 'CUSTOMER_TOKEN_' + String(row.CustomerID).trim();
}

// The active Customers row the link belongs to, as { name, companies }. Read on every request, so
// unticking Active or replacing the token closes the link at once.
function requireCustomer_(req) {
  const token = req.auth && req.auth.customerToken;
  const row = typeof token === 'string' && token.length >= MIN_TOKEN_LENGTH
    && readRows_('Customers').find(c => c.CustomerID !== '' && c.Active === true
      && props_().getProperty(customerTokenKey_(c)) === token);
  if (!row) throw new ApiError('CUSTOMER_LINK', 'ลิงก์นี้ใช้ไม่ได้ กรุณาติดต่อ DG เพื่อขอลิงก์ใหม่');
  return { name: row.CustomerName, companies: String(row.Companies).split(/[\s,]+/).filter(Boolean) };
}

// Display rows of the trips this customer may see: their companies, the last 31 days up to today.
// Plans for later days stay internal, but a trip already under way is shown: the night round of
// tomorrow's plan block starts at 18:00 tonight.
function customerTripRows_(customer, today) {
  const days = Number(configValue_('CustomerLookbackDays', LOOKBACK_DAYS)) || LOOKBACK_DAYS;
  const from = addDays(today, 1 - days);
  const started = t => STEPS.some(s => s.status === t.Status);
  return readDisplayRows_('Trips').filter(t => t.TripID && t.ScheduledAt && customer.companies.indexOf(t.Company) >= 0
    && t.ServiceDate >= from && (t.ServiceDate <= today || started(t)));
}

function customerTrips_(req) {
  const customer = requireCustomer_(req);
  const today = nowBangkok_().slice(0, 10);
  const names = destNames_();
  const trips = customerTripRows_(customer, today).sort(byScheduledAt_)
    .map(t => Object.assign(tripSummary_(t, names), { driverCode: t.DriverCode }));
  const dests = readDisplayRows_('Destinations').filter(d => trips.some(t => t.destCode === d.DestCode))
    .map(d => ({ destCode: d.DestCode, destName: d.DestName, color: d.Color }));
  return { customerName: customer.name, today: today, at: nowIso_(), dests: dests, trips: trips };
}

// One trip with its confirmed steps, the photos of those steps and the driver's name and photo.
function customerTrip_(req) {
  const customer = requireCustomer_(req);
  const trip = customerTripRows_(customer, nowBangkok_().slice(0, 10)).find(t => t.TripID === req.tripId);
  // One answer for unknown trips and those of other companies, so ids cannot be probed.
  if (!trip) throw new ApiError('TRIP_NOT_FOUND', 'เปิดเที่ยวนี้ไม่ได้ ข้อมูลอาจเปลี่ยนไปแล้ว');

  const steps = trip.Status === 'Cancelled' ? [] : stepTimes_(readRows_('Steps'), trip.TripID);
  const shown = STEPS.filter(s => steps.some(x => x.step === s.step))
    .reduce((fields, s) => fields.concat(s.fields.map(f => f.field)), []);
  const photos = shown.length
    ? readRows_('Photos').filter(p => p.TripID === trip.TripID && shown.indexOf(p.Field) >= 0) : [];
  const links = orWithoutPhotos_(() => tripLinks_(trip.FolderItemId, photos.map(p => p.ItemId)), {});

  const driver = readRows_('Drivers').find(d => driverCode_(d) !== '' && driverCode_(d) === trip.DriverCode);
  return Object.assign(tripSummary_(trip, destNames_()), {
    driverCode: trip.DriverCode,
    driverName: driver ? driver.Name : '',
    driverPhotoUrl: driver && driver.PhotoItemId ? orWithoutPhotos_(() => thumbnailUrl_(driver.PhotoItemId), null) : null,
    steps: steps,
    photos: photos.map(p => Object.assign({ field: p.Field, thumbUrl: null, url: null }, links[p.ItemId])),
  });
}

// Where the trucks of running trips are (step 1 confirmed, not yet Done). A trip left open by mistake stops
// being shown 24 hours after its plan time, because its truck is on other work by then.
// Only the place is sent. Speed, time, temperature and the rest are for the admin page.
function customerPositions_(req) {
  const customer = requireCustomer_(req);
  const now = nowBangkok_();
  const since = addDays(now.slice(0, 10), -GPS_TRIP_HOURS / 24) + now.slice(10);
  const running = customerTripRows_(customer, now.slice(0, 10))
    .filter(t => /^S\d$/.test(t.Status) && t.ScheduledAt >= since);
  if (!running.length) return { positions: [] };
  const trucks = truckPositions_();
  return { positions: running.filter(t => trucks[plainPlate_(t.Plate)]).map(t => {
    const truck = trucks[plainPlate_(t.Plate)];
    return { tripId: t.TripID, lat: truck.lat, lng: truck.lng };
  }) };
}

// The page still opens when OneDrive is down.
function orWithoutPhotos_(fn, fallback) {
  try {
    return fn();
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    return fallback;
  }
}

// Run from the Apps Script editor. Creates a token for each active customer that has none and logs the links.
// To replace a leaked link, delete its CUSTOMER_TOKEN_ script property and run this again.
function createCustomerLinks() {
  const rows = readRows_('Customers').filter(c => c.CustomerID !== '' && c.Active === true);
  if (!rows.length) console.warn('ยังไม่มีบัญชีที่ Active ในชีต Customers');
  rows.forEach(c => {
    const key = customerTokenKey_(c);
    if (!props_().getProperty(key)) {
      props_().setProperty(key, (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
    }
    console.log(c.CustomerID + ' ' + c.CustomerName + ': ' + CUSTOMER_PAGE_URL + '?t=' + props_().getProperty(key));
  });
}
