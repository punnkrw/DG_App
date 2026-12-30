// Driver actions. Identity always comes from the verified ID token.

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
  return me;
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
