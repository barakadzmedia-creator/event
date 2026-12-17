/**
 * Public registration: validation, duplicate prevention, ID generation, safe concurrent writes.
 */

// Letters the badge fonts can draw: Latin (incl. accents) and Arabic.
var NAME_ALLOWED = /^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF' .\-]+$/;
var LETTER = /[A-Za-z\u00C0-\u024F\u0620-\u064A\u066E-\u06D3\u06FA-\u06FF\u0750-\u077F]/g;

function apiRegister_(req) {
  var settings = getSettings_();
  if (!settings.registrationOpen) throw new ApiError('REGISTRATION_CLOSED', 'التسجيل مغلق حاليًا.');
  var input = validateRegistration_(req, settings);
  var requestId = /^[A-Za-z0-9-]{16,64}$/.test(String(req.requestId || '')) ? String(req.requestId) : '';
  var record;
  try {
    record = registerParticipant_(input, requestId, settings, 'web').record;
  } catch (err) {
    // Do not reveal anything about the existing registration to the web caller.
    if (err instanceof ApiError && err.code === 'DUPLICATE') throw new ApiError('DUPLICATE', err.message, { field: err.details.field });
    throw err;
  }
  record = ensureBadge_(record);
  if (record.status !== STATUS.GENERATED) {
    throw new ApiError('BADGE_FAILED', 'تم حفظ تسجيلك، لكن تعذّر إنشاء البادج الآن. يمكنك إعادة المحاولة.', publicRecord_(record));
  }
  return { participant: publicRecord_(record) };
}

/**
 * Saves a validated participant. Under the script lock: idempotency by requestId, duplicate check,
 * unique ID, append. Returns { record, existing }. Throws ApiError('DUPLICATE') with details.record.
 */
function registerParticipant_(input, requestId, settings, source) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new ApiError('BUSY', 'عدد كبير من التسجيلات في نفس اللحظة. حاول مرة أخرى بعد ثوانٍ.');
  try {
    var sheet = getSheet_();
    var all = readAllRecords_(sheet);

    // Same submission retried (network drop, or a form trigger that fired twice): same participant, no new row.
    if (requestId) {
      for (var i = 0; i < all.length; i++) {
        if (all[i].requestId === requestId) return { record: all[i], existing: true };
      }
    }
    if (settings.duplicatePrevention) {
      var dup = findDuplicate_(all, input, settings.duplicateKeys || []);
      if (dup) throw new ApiError('DUPLICATE', duplicateMessage_(dup.field), { field: dup.field, participantId: dup.record.participantId });
    }
    var record = {
      participantId: nextParticipantId_(settings.idPrefix, all),
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      organization: input.organization,
      registeredAt: new Date(),
      badgeUrl: '',
      status: STATUS.PENDING,
      fileId: '',
      accessToken: token_(),
      verifyToken: token_(),
      requestId: requestId,
      nameKey: input.nameKey,
      error: '',
      updatedAt: new Date(),
      source: source || 'web',
      emailedAt: ''
    };
    sheet.appendRow(recordToRow_(record));
    SpreadsheetApp.flush();
    return { record: record, existing: false };
  } finally {
    lock.releaseLock();
  }
}

/** Generates the badge unless it already exists. The registration is never removed on failure. */
function ensureBadge_(record) {
  if (record.status === STATUS.GENERATED) return record;
  return generateAndStoreBadge_(record.participantId) || record;
}

/** What the participant is allowed to see about their own registration. */
function publicRecord_(rec) {
  return {
    participantId: rec.participantId,
    fullName: rec.fullName,
    badgeStatus: rec.status,
    fileName: badgeFileName_(rec),
    accessToken: rec.accessToken,
    verifyToken: rec.verifyToken,
    registeredAt: iso_(rec.registeredAt)
  };
}

// ---------------------------------------------------------------- validation

function cleanText_(v, max) {
  var s = String(v === undefined || v === null ? '' : v);
  if (s.normalize) s = s.normalize('NFC');
  s = s.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.substring(0, max) : s;
}

function validateRegistration_(req, settings) {
  var errors = {};
  var fullName = cleanText_(req.fullName, 200);
  if (!fullName) errors.fullName = 'الاسم الكامل مطلوب.';
  else if (fullName.length > 80) errors.fullName = 'الاسم طويل جدًا (80 حرفًا كحدّ أقصى).';
  else if (!NAME_ALLOWED.test(fullName)) errors.fullName = 'الاسم يجب أن يحتوي على حروف عربية أو لاتينية فقط.';
  else if ((fullName.match(LETTER) || []).length < 3) errors.fullName = 'يرجى كتابة الاسم الكامل.';
  fullName = smartCase_(fullName);

  var fields = settings.fields || {};
  var email = fields.email === 'hidden' ? '' : cleanText_(req.email, 200).toLowerCase();
  var phone = fields.phone === 'hidden' ? '' : cleanText_(req.phone, 40).replace(/[\s().\-]/g, '');
  var organization = fields.organization === 'hidden' ? '' : cleanText_(req.organization, 200);

  if (email) {
    if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'البريد الإلكتروني غير صالح.';
  } else if (fields.email === 'required') errors.email = 'البريد الإلكتروني مطلوب.';

  if (phone) {
    if (!/^\+?\d{8,15}$/.test(phone)) errors.phone = 'رقم الهاتف غير صالح.';
  } else if (fields.phone === 'required') errors.phone = 'رقم الهاتف مطلوب.';

  if (organization) {
    if (organization.length > 120) errors.organization = 'اسم المؤسسة طويل جدًا.';
  } else if (fields.organization === 'required') errors.organization = 'المؤسسة / الجامعة مطلوبة.';

  if (Object.keys(errors).length) throw new ApiError('VALIDATION', 'يرجى تصحيح الحقول المشار إليها.', { fields: errors });
  return { fullName: fullName, email: email, phone: phone, organization: organization, nameKey: nameKey_(fullName) };
}

/** "tahar touhami" or "TAHAR TOUHAMI" -> "Tahar Touhami". Mixed case typed by the user is kept. */
function smartCase_(name) {
  var latin = name.replace(/[^A-Za-z\u00C0-\u024F]/g, '');
  if (!latin) return name;
  var allLower = latin === latin.toLowerCase();
  var allUpper = latin === latin.toUpperCase();
  if (!allLower && !allUpper) return name;
  return name.toLowerCase().replace(/(^|[\s\-'])([a-z\u00E0-\u024F])/g, function (m, sep, ch) { return sep + ch.toUpperCase(); });
}

/** Comparison key: case, accents, Arabic diacritics and letter variants ignored. */
function nameKey_(name) {
  var s = name.toLowerCase();
  if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[^a-z\u0600-\u06FF ]/g, ' ').replace(/\s+/g, ' ').trim();
  return s;
}

function phoneKey_(p) {
  var d = String(p || '').replace(/\D/g, '');
  return d.length >= 9 ? d.slice(-9) : d;
}

function findDuplicate_(records, input, keys) {
  for (var i = 0; i < records.length; i++) {
    var r = records[i];
    if (keys.indexOf('email') >= 0 && input.email && r.email && r.email.toLowerCase() === input.email) return { field: 'email', record: r };
    if (keys.indexOf('phone') >= 0 && input.phone && r.phone && phoneKey_(r.phone) === phoneKey_(input.phone)) return { field: 'phone', record: r };
    if (keys.indexOf('name') >= 0 && r.nameKey && r.nameKey === input.nameKey) return { field: 'name', record: r };
  }
  return null;
}

function duplicateMessage_(field) {
  if (field === 'email') return 'هذا البريد الإلكتروني مسجّل مسبقًا.';
  if (field === 'phone') return 'رقم الهاتف هذا مسجّل مسبقًا.';
  return 'هذا الاسم مسجّل مسبقًا.';
}

/** Must be called while holding the script lock. */
function nextParticipantId_(prefix, records) {
  prefix = String(prefix || '');
  var p = props_();
  var counter = parseInt(p.getProperty('ID_COUNTER') || '0', 10) || 0;
  // Never go below an ID already in the sheet (e.g. if the property was reset).
  records.forEach(function (r) {
    if (r.participantId.indexOf(prefix) === 0) {
      var n = parseInt(r.participantId.substring(prefix.length), 10);
      if (!isNaN(n) && n > counter) counter = n;
    }
  });
  counter += 1;
  p.setProperty('ID_COUNTER', String(counter));
  var num = String(counter);
  while (num.length < 4) num = '0' + num;
  return prefix + num;
}

// ---------------------------------------------------------------- participant badge access

function recordByAccessToken_(token) {
  if (!isToken_(token)) throw new ApiError('INVALID_TOKEN', 'رابط البادج غير صالح.');
  var rec = findRecordByColumn_('accessToken', token);
  if (!rec) throw new ApiError('INVALID_TOKEN', 'رابط البادج غير صالح أو منتهي.');
  return rec;
}

function apiGetBadge_(req) {
  var rec = recordByAccessToken_(String(req.accessToken || ''));
  var out = { participant: publicRecord_(rec) };
  if (req.includePdf) {
    if (rec.status !== STATUS.GENERATED || !rec.fileId) throw new ApiError('BADGE_NOT_READY', 'البادج غير جاهز بعد.', publicRecord_(rec));
    out.pdfBase64 = readBadgeBase64_(rec.fileId);
  }
  return out;
}

function apiRetryBadge_(req) {
  var rec = recordByAccessToken_(String(req.accessToken || ''));
  if (rec.status === STATUS.GENERATED) return { participant: publicRecord_(rec) };
  var cache = CacheService.getScriptCache();
  var key = 'retry_' + rec.participantId;
  var n = parseInt(cache.get(key) || '0', 10);
  if (n >= 5) throw new ApiError('TOO_MANY_RETRIES', 'محاولات كثيرة. انتظر بضع دقائق أو تواصل مع المنظمين.', publicRecord_(rec));
  cache.put(key, String(n + 1), 600);
  rec = generateAndStoreBadge_(rec.participantId) || rec;
  if (rec.status !== STATUS.GENERATED) {
    throw new ApiError('BADGE_FAILED', 'تعذّر إنشاء البادج مرة أخرى. تم إبلاغ المنظمين ويمكنهم إعادة إنشائه.', publicRecord_(rec));
  }
  return { participant: publicRecord_(rec) };
}

/**
 * Badge lookup for people who registered through the Google Form: the email they used + their name.
 * Both must match one registration. Rate-limited per email and globally.
 */
function apiFindBadge_(req) {
  var email = cleanText_(req.email, 200).toLowerCase();
  var name = cleanText_(req.fullName, 120);
  if (!email || !name) throw new ApiError('VALIDATION', 'اكتب البريد الإلكتروني والاسم الكامل.');
  var cache = CacheService.getScriptCache();
  var k1 = 'find_' + email, k2 = 'find_all';
  var n1 = parseInt(cache.get(k1) || '0', 10), n2 = parseInt(cache.get(k2) || '0', 10);
  if (n1 >= 5 || n2 >= 300) throw new ApiError('TOO_MANY_RETRIES', 'محاولات كثيرة. حاول بعد 10 دقائق.');
  cache.put(k1, String(n1 + 1), 600);
  cache.put(k2, String(n2 + 1), 600);
  var key = nameKey_(smartCase_(name));
  var all = readAllRecords_(getSheet_());
  for (var i = all.length - 1; i >= 0; i--) {
    var r = all[i];
    if (r.email && r.email.toLowerCase() === email && r.nameKey === key) return { participant: publicRecord_(r) };
  }
  throw new ApiError('NOT_FOUND', 'لم نجد تسجيلًا بهذا البريد وهذا الاسم. اكتبهما كما أدخلتهما في الاستمارة.');
}
