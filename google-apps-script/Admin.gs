/**
 * Administrator API. The password is stored only as a salted, iterated SHA-256 hash in script
 * properties; sessions are random tokens kept in the script cache for 6 hours.
 */

var SESSION_SECONDS = 6 * 60 * 60;
var HASH_ROUNDS = 400;

function hashPassword_(salt, password) {
  var h = salt + ':' + password;
  for (var i = 0; i < HASH_ROUNDS; i++) {
    h = bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + ':' + salt, Utilities.Charset.UTF_8));
  }
  return h;
}

function setAdminPassword_(password) {
  var salt = token_();
  props_().setProperties({ ADMIN_PASSWORD_SALT: salt, ADMIN_PASSWORD_HASH: hashPassword_(salt, password) });
}

function constantTimeEquals_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function checkPassword_(password) {
  var salt = props_().getProperty('ADMIN_PASSWORD_SALT');
  var hash = props_().getProperty('ADMIN_PASSWORD_HASH');
  if (!salt || !hash) throw new ApiError('NOT_CONFIGURED', 'لم يتم تعيين كلمة مرور المدير. راجع دليل الإعداد.');
  return constantTimeEquals_(hashPassword_(salt, String(password || '')), hash);
}

function requireAdmin_(req) {
  var t = String(req.token || '');
  if (!isToken_(t) || !CacheService.getScriptCache().get('adm_' + t)) {
    throw new ApiError('UNAUTHORIZED', 'انتهت الجلسة. سجّل الدخول من جديد.');
  }
  CacheService.getScriptCache().put('adm_' + t, '1', SESSION_SECONDS); // sliding expiry
}

function apiAdminLogin_(req) {
  var cache = CacheService.getScriptCache();
  var fails = parseInt(cache.get('login_fails') || '0', 10);
  if (fails >= 10) throw new ApiError('LOCKED', 'محاولات دخول كثيرة. حاول بعد 15 دقيقة.');
  if (!checkPassword_(req.password)) {
    cache.put('login_fails', String(fails + 1), 900);
    Utilities.sleep(800);
    throw new ApiError('BAD_PASSWORD', 'كلمة المرور غير صحيحة.');
  }
  var token = token_();
  cache.put('adm_' + token, '1', SESSION_SECONDS);
  return { token: token, expiresInSeconds: SESSION_SECONDS };
}

function apiAdminLogout_(req) {
  var t = String(req.token || '');
  if (isToken_(t)) CacheService.getScriptCache().remove('adm_' + t);
  return {};
}

function apiAdminChangePassword_(req) {
  requireAdmin_(req);
  if (!checkPassword_(req.currentPassword)) throw new ApiError('BAD_PASSWORD', 'كلمة المرور الحالية غير صحيحة.');
  var next = String(req.newPassword || '');
  if (next.length < 10) throw new ApiError('VALIDATION', 'كلمة المرور الجديدة يجب أن تكون 10 أحرف على الأقل.');
  setAdminPassword_(next);
  return {};
}

// ---------------------------------------------------------------- participants

function apiAdminList_(req) {
  requireAdmin_(req);
  var records = readAllRecords_(getSheet_());
  var today = todayKey_(new Date());
  var stats = { total: records.length, today: 0, generated: 0, failed: 0, pending: 0 };
  var participants = records.map(function (r) {
    if (r.registeredAt instanceof Date && todayKey_(r.registeredAt) === today) stats.today++;
    if (r.status === STATUS.GENERATED) stats.generated++;
    else if (r.status === STATUS.FAILED) stats.failed++;
    else stats.pending++;
    return {
      participantId: r.participantId,
      fullName: r.fullName,
      email: r.email,
      phone: r.phone,
      organization: r.organization,
      role: r.role,
      registeredAt: iso_(r.registeredAt),
      badgeUrl: r.badgeUrl,
      badgeStatus: r.status,
      fileName: badgeFileName_(r),
      lastError: r.error,
      verifyToken: r.verifyToken
    };
  });
  participants.reverse(); // newest first
  return { stats: stats, participants: participants, spreadsheetUrl: getSpreadsheet_().getUrl() };
}

function apiAdminGetBadge_(req) {
  requireAdmin_(req);
  var rec = getRecordById_(String(req.participantId || ''));
  if (!rec) throw new ApiError('NOT_FOUND', 'المشارك غير موجود.');
  if (rec.status !== STATUS.GENERATED || !rec.fileId) throw new ApiError('BADGE_NOT_READY', 'لا يوجد بادج جاهز لهذا المشارك.');
  return { fileName: badgeFileName_(rec), pdfBase64: readBadgeBase64_(rec.fileId) };
}

function apiAdminRegenerate_(req) {
  requireAdmin_(req);
  var id = String(req.participantId || '');
  if (!getRecordById_(id)) throw new ApiError('NOT_FOUND', 'المشارك غير موجود.');
  var rec = afterRegenerate_(generateAndStoreBadge_(id));
  return { participantId: rec.participantId, badgeStatus: rec.status, lastError: rec.error };
}

function apiAdminRegenerateFailed_(req) {
  requireAdmin_(req);
  var started = Date.now();
  var failed = readAllRecords_(getSheet_()).filter(function (r) { return r.status !== STATUS.GENERATED; });
  var done = 0, ok = 0;
  for (var i = 0; i < failed.length; i++) {
    if (Date.now() - started > 4 * 60 * 1000) break; // stay well under the 6-minute limit
    var rec = afterRegenerate_(generateAndStoreBadge_(failed[i].participantId));
    done++;
    if (rec && rec.status === STATUS.GENERATED) ok++;
  }
  return { attempted: done, succeeded: ok, remaining: failed.length - done };
}

/** A form registrant whose badge failed first never got the email: send it once the badge exists. */
function afterRegenerate_(rec) {
  if (rec && rec.status === STATUS.GENERATED && rec.source === 'form' && !rec.emailedAt) {
    emailBadge_(rec, false);
    return getRecordById_(rec.participantId);
  }
  return rec;
}

// ---------------------------------------------------------------- settings

function apiAdminGetSettings_(req) {
  requireAdmin_(req);
  var s = getSettings_();
  return {
    settings: s,
    system: {
      renderConfigured: !!(props_().getProperty('RENDER_URL') && props_().getProperty('RENDER_SECRET')),
      driveFolderUrl: getBadgeFolder_().getUrl(),
      spreadsheetUrl: getSpreadsheet_().getUrl(),
      customTemplate: !!s.templateFileId,
      formConnected: !!props_().getProperty('FORM_ID') && s.registrationMode === 'form',
      formPublicUrl: s.formPublicUrl,
      emailQuota: mailQuota_(),
      publicAppUrlSet: !!props_().getProperty('PUBLIC_APP_URL')
    }
  };
}

function apiAdminSaveSettings_(req) {
  requireAdmin_(req);
  var cur = getSettings_();
  var inS = req.settings || {};
  var modes = ['hidden', 'optional', 'required'];
  var next = JSON.parse(JSON.stringify(cur));

  if ('eventName' in inS) next.eventName = cleanText_(inS.eventName, 150);
  if ('eventNameEn' in inS) next.eventNameEn = cleanText_(inS.eventNameEn, 150);
  if ('welcomeMessage' in inS) next.welcomeMessage = cleanText_(inS.welcomeMessage, 300);
  if ('eventLogoUrl' in inS) {
    var u = cleanText_(inS.eventLogoUrl, 500);
    if (u && !/^https:\/\//.test(u)) throw new ApiError('VALIDATION', 'رابط الشعار يجب أن يبدأ بـ https://');
    next.eventLogoUrl = u;
  }
  if ('registrationOpen' in inS) next.registrationOpen = !!inS.registrationOpen;
  if ('emailBadge' in inS) next.emailBadge = !!inS.emailBadge;
  if ('reportEnabled' in inS) next.reportEnabled = !!inS.reportEnabled;
  if ('registrationMode' in inS && ['web', 'form'].indexOf(inS.registrationMode) >= 0) next.registrationMode = inS.registrationMode;
  if (inS.formQuestions && typeof inS.formQuestions === 'object') {
    Object.keys(next.formQuestions).forEach(function (f) {
      if (typeof inS.formQuestions[f] === 'string') next.formQuestions[f] = cleanText_(inS.formQuestions[f], 200);
    });
  }
  if ('duplicatePrevention' in inS) next.duplicatePrevention = !!inS.duplicatePrevention;
  if ('duplicateKeys' in inS) {
    next.duplicateKeys = (inS.duplicateKeys || []).filter(function (k) { return ['email', 'phone', 'name'].indexOf(k) >= 0; });
  }
  if (inS.fields) {
    ['email', 'phone', 'organization'].forEach(function (f) {
      if (modes.indexOf(inS.fields[f]) >= 0) next.fields[f] = inS.fields[f];
    });
  }
  if ('idPrefix' in inS) {
    var p = cleanText_(inS.idPrefix, 12);
    if (!/^[A-Za-z0-9-]{0,12}$/.test(p)) throw new ApiError('VALIDATION', 'بادئة المعرّف: حروف لاتينية وأرقام وشرطة فقط.');
    next.idPrefix = p;
  }
  if (!next.eventName) throw new ApiError('VALIDATION', 'اسم الحدث مطلوب.');
  saveSettings_(next);
  var warning = next.registrationOpen !== cur.registrationOpen ? syncFormOpen_(next.registrationOpen) : '';
  return { settings: next, warning: warning };
}

function apiAdminUploadLogo_(req) {
  requireAdmin_(req);
  var type = String(req.mimeType || '');
  if (['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].indexOf(type) < 0) throw new ApiError('VALIDATION', 'صيغة الصورة غير مدعومة.');
  var bytes = Utilities.base64Decode(String(req.base64 || ''));
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw new ApiError('VALIDATION', 'حجم الشعار يجب أن يكون أقل من 2 ميغابايت.');
  var file = getAssetsFolder_().createFile(Utilities.newBlob(bytes, type, 'event-logo-' + Date.now()));
  try {
    // Only the logo is shared publicly (it is shown on the public registration page).
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    file.setTrashed(true);
    throw new ApiError('DRIVE_PERMISSION', 'لا يسمح حسابك بمشاركة الملفات للعموم. ضع رابط شعار عامًّا بدلًا من ذلك.');
  }
  var s = getSettings_();
  s.eventLogoUrl = 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w800';
  saveSettings_(s);
  return { eventLogoUrl: s.eventLogoUrl };
}

// ---------------------------------------------------------------- badge template

function apiAdminTestRender_(req) {
  requireAdmin_(req);
  var name = cleanText_(req.name, 80) || 'Tahar Touhami';
  var blob;
  try {
    blob = renderBadgePdf_(smartCase_(name), 'PREVIEW');
  } catch (e) {
    throw new ApiError('RENDER_FAILED', 'فشل إنشاء النموذج: ' + errText_(e));
  }
  return { fileName: 'Preview_' + name.replace(/\s+/g, '_') + '.pdf', pdfBase64: Utilities.base64Encode(blob.getBytes()) };
}

function apiAdminUploadTemplate_(req) {
  requireAdmin_(req);
  var b64 = String(req.base64 || '');
  var bytes = Utilities.base64Decode(b64);
  if (bytes.length < 5 || bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70) throw new ApiError('VALIDATION', 'الملف يجب أن يكون PDF.');
  if (bytes.length > 3 * 1024 * 1024) throw new ApiError('VALIDATION', 'حجم القالب يجب أن يكون أقل من 3 ميغابايت.');
  // Validate with a real render before activating it.
  try {
    renderBadgePdf_('Tahar Touhami', 'TEMPLATE-CHECK', b64);
  } catch (e) {
    throw new ApiError('BAD_TEMPLATE', 'القالب غير صالح: ' + errText_(e));
  }
  var file = getAssetsFolder_().createFile(Utilities.newBlob(bytes, 'application/pdf', 'badge-template-' + Date.now() + '.pdf'));
  var s = getSettings_();
  s.templateFileId = file.getId();
  saveSettings_(s);
  return { templateFileId: file.getId() };
}

function apiAdminResetTemplate_(req) {
  requireAdmin_(req);
  var s = getSettings_();
  s.templateFileId = '';
  saveSettings_(s);
  return {};
}

function mailQuota_() {
  try { return MailApp.getRemainingDailyQuota(); } catch (e) { return -1; }
}

// ---------------------------------------------------------------- committee reports

/** All reports, or one with req.participantId. Returns the questions too, so the client needs no copy. */
function apiAdminReports_(req) {
  requireAdmin_(req);
  var only = String(req.participantId || '');
  var rows = readReports_();
  if (only) rows = rows.filter(function (r) { return r.participantId === only; });
  return { form: REPORT_FORM, reports: rows };
}
