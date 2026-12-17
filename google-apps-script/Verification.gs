/**
 * Public verification for the per-participant QR code: /verify/<verifyToken>.
 * The QR holds only a random token, never personal data.
 */
function apiVerify_(req) {
  var token = String(req.verifyToken || '');
  if (!isToken_(token)) throw new ApiError('INVALID_TOKEN', 'رمز التحقق غير صالح.');
  var rec = findRecordByColumn_('verifyToken', token);
  if (!rec) throw new ApiError('INVALID_TOKEN', 'رمز التحقق غير صالح أو غير موجود.');
  var s = getSettings_();
  return {
    verification: {
      participantName: rec.fullName,
      participantId: rec.participantId,
      eventName: s.eventName,
      eventNameEn: s.eventNameEn,
      registrationStatus: 'Registered',
      badgeStatus: rec.status,
      registeredAt: iso_(rec.registeredAt)
    }
  };
}
