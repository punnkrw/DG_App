// Driver actions. Identity always comes from the verified ID token.

const MAX_PROFILE_BYTES = 1024 * 1024;
const HISTORY_DAYS = 7;

// Works for any LINE user, so the page can show "not registered" or "waiting for approval".
// A user who is not registered also gets the driver codes still free to register.
function driverMe_(req) {
  const user = requireUser_(req);
  const rows = readRows_('Drivers');
  const d = rows.find(r => r.LineUserId === user.userId);
  const me = {
    userId: user.userId,
    lineName: user.name,
    driver: d ? { driverCode: String(d.DriverCode), name: d.Name, status: d.Status } : null,
  };
  if (!d) me.choices = rows.filter(canRegister_).map(r => ({ driverCode: String(r.DriverCode), name: r.Name }));
  if (d && d.Status === 'Active' && d.PhotoItemId) {
    try {
      me.photoUrl = thumbnailUrl_(d.PhotoItemId);
    } catch (err) {
      console.error(err && err.stack ? err.stack : err); // the app still opens when OneDrive is down
    }
  }
  return me;
}

// Replaces the caller's profile photo. The old file moves to drivers/_history first, because uploading to
// the same name would overwrite it. OneDrive work stays outside the lock.
function driverSetPhoto_(req) {
  const { user, driver } = requireDriver_(req);
  const bytes = decodeJpeg_(req.dataBase64, MAX_PROFILE_BYTES);
  const folder = ROOT_FOLDER + '/drivers';
  const code = driverCode_(driver);
  if (driver.PhotoItemId) {
    const stamp = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyyMMdd-HHmmss');
    moveToHistory_(driver.PhotoItemId, folder, code + '_' + stamp + '.jpg');
  }
  const item = uploadJpeg_(folder, code + '.jpg', bytes);
  return withLock_(() => {
    // Look the row up again: the admin may have sorted or changed rows during the upload.
    const i = readRows_('Drivers').findIndex(d => d.LineUserId === user.userId);
    if (i < 0) throw new ApiError('NOT_DRIVER', 'บัญชีนี้ยังไม่ได้รับอนุมัติเป็นคนขับ');
    updateRow_('Drivers', i + 2, { PhotoItemId: item.itemId });
    return { saved: true };
  });
}

// The admin prepares the row (DriverCode, Name); a row already linked to LINE or set Inactive is not offered.
function canRegister_(row) {
  return row.DriverCode !== '' && row.LineUserId === '' && row.Status !== 'Inactive';
}

// Links the caller's LINE account to a prepared driver row as Pending. The admin approves by setting Active.
// Repeating the same request is harmless; changing to another code needs the admin to clear LineUserId.
function driverRegister_(req) {
  const user = requireUser_(req);
  const code = typeof req.driverCode === 'string' ? req.driverCode : '';
  if (!code) throw new ApiError('BAD_REQUEST', 'กรุณาเลือกชื่อของคุณ');

  withLock_(() => {
    const rows = readRows_('Drivers');
    const mine = rows.find(r => r.LineUserId === user.userId);
    if (mine) {
      if (String(mine.DriverCode) === code) return;
      throw new ApiError('ALREADY_REGISTERED', 'บัญชี LINE นี้ลงทะเบียนเป็น ' + mine.DriverCode + ' แล้ว ถ้าเลือกผิดให้แจ้งแอดมิน');
    }
    const i = rows.findIndex(r => String(r.DriverCode) === code);
    if (i < 0) throw new ApiError('DRIVER_NOT_FOUND', 'ไม่พบรหัสคนขับนี้');
    if (!canRegister_(rows[i])) throw new ApiError('DRIVER_TAKEN', 'รหัสนี้ลงทะเบียนไปแล้วหรือปิดการใช้งาน กรุณาแจ้งแอดมิน');

    // LineUserId, Status, RegisteredAt are adjacent in SCHEMA.
    const cells = ss_().getSheetByName('Drivers').getRange(i + 2, SCHEMA.Drivers.indexOf('LineUserId') + 1, 1, 3);
    cells.setValues([[user.userId, 'Pending', new Date()]]);
    // The LINE name lets the admin check who asked before approving.
    cells.getCell(1, 1).setNote('ชื่อใน LINE: ' + user.name);
  });
  return driverMe_(req);
}

// The plan for yesterday, today and tomorrow (by ServiceDate). Drivers see everyone's plan, but another
// driver's trip carries only the time, destination and status: no TripID, plate, weight or photos.
function driverCalendar_(req) {
  const me = driverCode_(requireDriver_(req).driver);
  const now = nowBangkok_();
  const today = now.slice(0, 10);
  const days = [-1, 0, 1].map(n => addDays(today, n));

  const trips = readDisplayRows_('Trips')
    .filter(t => days.indexOf(t.ServiceDate) >= 0 && t.ScheduledAt && t.DriverCode && t.Status !== 'Cancelled')
    .sort(byScheduledAt_)
    .map(t => {
      const slot = {
        serviceDate: t.ServiceDate, round: Number(t.Round), driverCode: t.DriverCode,
        planTime: t.ScheduledAt.slice(11), destCode: t.DestCode, status: t.Status,
      };
      if (t.DriverCode === me) {
        slot.tripId = t.TripID;
        slot.canOpen = driverCanOpen(t.ScheduledAt, t.Status, now);
      }
      return slot;
    });

  // A driver switched to Inactive keeps a row while the plan still shows their trips.
  const drivers = readRows_('Drivers')
    .filter(d => driverCode_(d) && (d.Status !== 'Inactive' || trips.some(t => t.driverCode === driverCode_(d))))
    .map(d => ({ driverCode: driverCode_(d), reserve: d.Reserve === true }))
    .sort((a, b) => (b.driverCode === me) - (a.driverCode === me) || a.reserve - b.reserve);
  return { me: me, today: today, days: days, drivers: drivers, trips: trips };
}

// The caller's own trips that can be opened now.
function driverTrips_(req) {
  const me = driverCode_(requireDriver_(req).driver);
  const now = nowBangkok_();
  const names = destNames_();
  return {
    trips: readDisplayRows_('Trips')
      .filter(t => t.DriverCode === me && driverCanOpen(t.ScheduledAt, t.Status, now))
      .sort(byScheduledAt_)
      .map(t => tripSummary_(t, names)),
  };
}

// The caller's own trips of the last 7 days (by ServiceDate, today included) whose plan time has passed or
// that are already under way, newest first, with the time of every sent step.
function driverHistory_(req) {
  const me = driverCode_(requireDriver_(req).driver);
  const now = nowBangkok_();
  const today = now.slice(0, 10);
  const from = addDays(today, 1 - HISTORY_DAYS);
  const names = destNames_();
  const steps = readRows_('Steps');
  return {
    trips: readDisplayRows_('Trips')
      .filter(t => t.DriverCode === me && t.ServiceDate >= from && t.ServiceDate <= today && t.ScheduledAt
        && t.Status !== 'Cancelled' && (t.Status !== 'Planned' || t.ScheduledAt <= now))
      .sort((a, b) => byScheduledAt_(b, a))
      .map(t => Object.assign(tripSummary_(t, names), { steps: stepTimes_(steps, t.TripID) })),
  };
}

function stepTimes_(steps, tripId) {
  return steps.filter(s => s.TripID === tripId).map(s => ({ step: Number(s.Step), submittedAt: iso_(s.SubmittedAt) }));
}

// One own trip with the time of every sent step and the latest photo of every field.
function driverTrip_(req) {
  const trip = ownTrip_(driverCode_(requireDriver_(req).driver), req.tripId).trip;
  const steps = stepTimes_(readRows_('Steps'), trip.TripID);
  const photos = readRows_('Photos').filter(p => p.TripID === trip.TripID);
  let thumbs = {};
  try {
    thumbs = tripThumbnails_(trip.FolderItemId, photos.map(p => p.ItemId));
  } catch (err) {
    console.error(err && err.stack ? err.stack : err); // the trip still opens when OneDrive is down
  }
  return Object.assign(tripSummary_(trip, destNames_()), {
    steps: steps,
    photos: photos.map(p => ({ field: p.Field, version: Number(p.Version), thumbUrl: thumbs[p.ItemId] || null })),
  });
}

// The driver's own trip as a display row, with its row number in the sheet. Read again on every request,
// so a changed DriverCode or a cancelled trip applies at once.
function ownTrip_(me, tripId) {
  const rows = readDisplayRows_('Trips');
  const i = tripId ? rows.findIndex(t => t.TripID === tripId) : -1;
  const trip = rows[i];
  // One answer for unknown and other drivers' trips, so ids cannot be probed.
  if (!trip || trip.DriverCode !== me || !driverCanOpen(trip.ScheduledAt, trip.Status, nowBangkok_())) {
    throw new ApiError('TRIP_NOT_FOUND', 'เปิดเที่ยวนี้ไม่ได้ แผนอาจเปลี่ยนไปแล้ว กรุณาดูแผนล่าสุด');
  }
  return { trip: trip, row: i + 2 };
}

function driverCode_(row) {
  return String(row.DriverCode).trim();
}

function byScheduledAt_(a, b) {
  return a.ScheduledAt < b.ScheduledAt ? -1 : a.ScheduledAt > b.ScheduledAt ? 1 : 0;
}

function destNames_() {
  return Object.fromEntries(readDisplayRows_('Destinations').map(d => [d.DestCode, d.DestName]));
}

// t: a display row of Trips.
function tripSummary_(t, names) {
  const weight = parseFloat(t.PlannedWeightKg.replace(/,/g, ''));
  return {
    tripId: t.TripID, serviceDate: t.ServiceDate, scheduledAt: t.ScheduledAt, round: Number(t.Round),
    company: t.Company, destCode: t.DestCode, destName: names[t.DestCode] || t.DestCode,
    plate: t.Plate, weightKg: isNaN(weight) ? null : weight, status: t.Status,
  };
}
