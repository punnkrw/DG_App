// Reporting a trip: one photo at a time, then confirming each step.

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

// Stores one photo. A field that already has one is replaced: the old file moves to _history, Version goes
// up by one and EditLog gets a row. Step times never change here.
function photoUpload_(req) {
  const me = driverCode_(requireDriver_(req).driver);
  const step = STEPS.find(s => s.fields.some(f => f.field === req.field));
  if (!step) throw new ApiError('BAD_FIELD', 'ไม่รู้จักช่องรูปนี้');
  const trip = ownTrip_(me, req.tripId).trip;
  checkStepOrder_(trip.TripID, step.step);
  const bytes = decodeJpeg_(req.dataBase64);
  const original = req.originalBase64 && req.field.indexOf('_Doc_') > 0 ? decodeJpeg_(req.originalBase64) : null;

  // OneDrive work stays outside the lock. The old file moves first, because uploading to the same name
  // would overwrite it. Repeating after a failure is safe: the old file just gets the same name again.
  const folder = trip.FolderItemId ? { id: trip.FolderItemId } : tripFolderPath_(trip);
  const fileName = req.field + '.jpg';
  const old = findPhoto_(trip.TripID, req.field);
  // The uncropped photo of a document. Each version has its own name, so nothing needs to move to _history.
  if (original) {
    uploadJpeg_(folder, '_original/' + req.field + '_v' + (old ? Number(old.photo.Version) + 1 : 1) + '.jpg', original);
  }
  const oldName = old && req.field + '_v' + old.photo.Version + '.jpg';
  if (old) moveToHistory_(old.photo.ItemId, folder, oldName);
  const item = uploadJpeg_(folder, fileName, bytes);

  return withLock_(() => {
    const now = new Date();
    const stamp = { ItemId: item.itemId, FileName: fileName, UploadedAt: now, UploadedBy: me };
    const current = findPhoto_(trip.TripID, req.field);
    let version = 1;
    if (!current) {
      appendRow_('Photos', Object.assign({ TripID: trip.TripID, Field: req.field, Version: 1 }, stamp));
    } else {
      // The same item means a parallel request already recorded this file.
      version = Number(current.photo.Version) + (current.photo.ItemId === item.itemId ? 0 : 1);
      updateRow_('Photos', current.row, Object.assign({ Version: version }, stamp));
      if (current.photo.ItemId !== item.itemId) {
        appendRow_('EditLog', { Timestamp: now, Actor: me, Source: 'driver', TripID: trip.TripID, Field: req.field,
          OldValue: '_history/' + oldName, NewValue: fileName + ' (v' + version + ')' });
      }
    }
    // Look the row up again: the admin may have sorted or added rows during the upload.
    const i = readDisplayRows_('Trips').findIndex(t => t.TripID === trip.TripID);
    if (i >= 0 && !trip.FolderItemId) updateRow_('Trips', i + 2, { FolderItemId: item.folderId });
    return { field: req.field, version: version };
  });
}

// Confirms a step at server time. Repeating a confirmed step returns the first time unchanged.
function stepSubmit_(req) {
  const me = driverCode_(requireDriver_(req).driver);
  const step = STEPS.find(s => s.step === req.step);
  if (!step) throw new ApiError('BAD_REQUEST', 'ไม่รู้จักขั้นนี้');

  return withLock_(() => {
    const own = ownTrip_(me, req.tripId);
    const id = own.trip.TripID;
    const sent = readRows_('Steps').find(s => s.TripID === id && Number(s.Step) === step.step);
    if (sent) return { status: own.trip.Status, submittedAt: iso_(sent.SubmittedAt) };

    checkStepOrder_(id, step.step);
    const missing = step.fields.filter(f => f.required && !findPhoto_(id, f.field)).map(f => f.label);
    if (missing.length) throw new ApiError('PHOTOS_MISSING', 'ยังขาดรูป: ' + missing.join(', '));

    const now = new Date();
    appendRow_('Steps', { TripID: id, Step: step.step, SubmittedAt: now, SubmittedBy: me });
    updateRow_('Trips', own.row, { Status: step.status, UpdatedAt: now });
    return { status: step.status, submittedAt: iso_(now) };
  });
}

function checkStepOrder_(tripId, step) {
  if (step === 1 || readRows_('Steps').some(s => s.TripID === tripId && Number(s.Step) === step - 1)) return;
  throw new ApiError('STEP_ORDER', 'ต้องส่งขั้น ' + (step - 1) + ' ก่อน');
}

function findPhoto_(tripId, field) {
  const rows = readRows_('Photos');
  const i = rows.findIndex(p => p.TripID === tripId && p.Field === field);
  return i < 0 ? null : { photo: rows[i], row: i + 2 };
}

function decodeJpeg_(dataBase64, maxBytes = MAX_PHOTO_BYTES) {
  if (typeof dataBase64 !== 'string' || !dataBase64) throw new ApiError('BAD_PHOTO', 'ไม่พบรูป กรุณาถ่ายใหม่');
  const tooBig = () => new ApiError('PHOTO_TOO_BIG', 'รูปใหญ่เกิน ' + maxBytes / 1024 / 1024 + ' MB กรุณาถ่ายใหม่');
  if (dataBase64.length > Math.ceil(maxBytes / 3) * 4) throw tooBig();
  let bytes = [];
  try { bytes = Utilities.base64Decode(dataBase64); } catch (err) { /* refused below */ }
  // Apps Script bytes are signed. Every JPEG starts with FF D8 FF.
  if (![0xFF, 0xD8, 0xFF].every((b, i) => (bytes[i] & 0xFF) === b)) {
    throw new ApiError('BAD_PHOTO', 'ไฟล์นี้ไม่ใช่รูป JPEG กรุณาถ่ายใหม่');
  }
  if (bytes.length > maxBytes) throw tooBig();
  return bytes;
}
