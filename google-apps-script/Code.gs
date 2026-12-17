/**
 * Event registration backend (Google Apps Script Web App).
 *
 * Entry points: doGet / doPost. Every request is JSON: { action: string, ...params }.
 * The frontend sends POST with Content-Type text/plain (avoids a CORS preflight).
 *
 * Script properties (Project Settings > Script properties):
 *   RENDER_URL        https://<your-vercel-app>.vercel.app/api/render-badge   (required)
 *   RENDER_SECRET     same value as RENDER_SECRET on Vercel, >= 32 chars       (required)
 *   ADMIN_PASSWORD    set once before running setup(); it is hashed and removed (required once)
 *   SPREADSHEET_ID    optional: use an existing spreadsheet; setup() creates one otherwise
 *   DRIVE_FOLDER_ID   optional: use an existing folder; setup() creates one otherwise
 *   PUBLIC_APP_URL    https://<your-vercel-app>.vercel.app (used in badge emails)            (required for Forms)
 *   FORM_ID           edit URL or ID of the Google Form used for registration; then run connectForm()
 * Managed automatically: ADMIN_PASSWORD_HASH, ADMIN_PASSWORD_SALT, ID_COUNTER, SETTINGS, ASSETS_FOLDER_ID.
 */

var SHEET_NAME = 'Participants';
// Columns are only ever added at the end, so rows written by older versions keep their meaning.
var HEADERS = [
  'Participant ID', 'Full Name', 'Email', 'Phone', 'Wilaya',
  'Registration Date', 'Badge PDF URL', 'Badge Status',
  // Technical columns (hidden by setup):
  'Drive File ID', 'Access Token', 'Verify Token', 'Request ID', 'Name Key', 'Last Error', 'Updated At',
  'Source', 'Emailed At',
  // Visible again:
  'Role'
];
var FIELD_KEYS = [
  'participantId', 'fullName', 'email', 'phone', 'organization',
  'registeredAt', 'badgeUrl', 'status',
  'fileId', 'accessToken', 'verifyToken', 'requestId', 'nameKey', 'error', 'updatedAt',
  'source', 'emailedAt',
  'role'
];
var VISIBLE_COLUMNS = 8;
var TECH_COLUMNS = 9; // columns VISIBLE_COLUMNS+1 .. VISIBLE_COLUMNS+TECH_COLUMNS are hidden
var STATUS = { PENDING: 'Pending', GENERATED: 'Generated', FAILED: 'Failed' };

var DEFAULT_SETTINGS = {
  eventName: 'الملتقى الوطني التاسع لشباب البركة',
  eventNameEn: 'The 9th National Forum of Al-Baraka Youth',
  welcomeMessage: 'أهلًا بك! سجّل اسمك واحصل على بادج المشاركة الخاص بك فورًا.',
  eventLogoUrl: '',
  registrationOpen: true,
  duplicatePrevention: true,
  duplicateKeys: ['email', 'phone'],
  fields: { email: 'optional', phone: 'optional', organization: 'optional' },
  idPrefix: 'BRK26-',
  templateFileId: '',
  // Google Forms registration (set by connectForm())
  registrationMode: 'web',          // 'form' once a Google Form is connected
  formPublicUrl: '',
  emailBadge: true,                 // email the PDF to the participant after a form submission
  formQuestions: { fullName: '', firstName: '', lastName: '', email: '', phone: '', organization: '' },
  // Web registration includes the committee report (questions in ReportForm.gs); answers go to the Reports sheet.
  reportEnabled: false
};

// ---------------------------------------------------------------- routing

function doGet(e) {
  var params = (e && e.parameter) || {};
  if (!params.action) return json_({ ok: true, service: 'event-registration', time: new Date().toISOString() });
  return handle_(params);
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, code: 'BAD_JSON', error: 'طلب غير صالح.' });
  }
  return handle_(body);
}

var ROUTES = {
  getConfig: function (req) { return apiGetConfig_(req); },
  register: function (req) { return apiRegister_(req); },
  getBadge: function (req) { return apiGetBadge_(req); },
  findBadge: function (req) { return apiFindBadge_(req); },
  retryBadge: function (req) { return apiRetryBadge_(req); },
  verify: function (req) { return apiVerify_(req); },
  adminLogin: function (req) { return apiAdminLogin_(req); },
  adminLogout: function (req) { return apiAdminLogout_(req); },
  adminList: function (req) { return apiAdminList_(req); },
  adminGetBadge: function (req) { return apiAdminGetBadge_(req); },
  adminRegenerate: function (req) { return apiAdminRegenerate_(req); },
  adminRegenerateFailed: function (req) { return apiAdminRegenerateFailed_(req); },
  adminGetSettings: function (req) { return apiAdminGetSettings_(req); },
  adminSaveSettings: function (req) { return apiAdminSaveSettings_(req); },
  adminTestRender: function (req) { return apiAdminTestRender_(req); },
  adminUploadLogo: function (req) { return apiAdminUploadLogo_(req); },
  adminUploadTemplate: function (req) { return apiAdminUploadTemplate_(req); },
  adminResetTemplate: function (req) { return apiAdminResetTemplate_(req); },
  adminChangePassword: function (req) { return apiAdminChangePassword_(req); },
  adminReports: function (req) { return apiAdminReports_(req); }
};

function handle_(req) {
  try {
    var fn = ROUTES[String(req.action || '')];
    if (!fn) throw new ApiError('UNKNOWN_ACTION', 'إجراء غير معروف.');
    var data = fn(req) || {};
    data.ok = true;
    return json_(data);
  } catch (err) {
    if (err instanceof ApiError) {
      return json_({ ok: false, code: err.code, error: err.message, details: err.details || null });
    }
    console.error('Unhandled error: ' + (err && err.stack ? err.stack : err));
    return json_({ ok: false, code: 'SERVER_ERROR', error: 'حدث خطأ في الخادم. حاول مرة أخرى بعد قليل.' });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function ApiError(code, message, details) {
  this.name = 'ApiError';
  this.code = code;
  this.message = message;
  this.details = details;
  this.stack = new Error(message).stack;
}
ApiError.prototype = Object.create(Error.prototype);
ApiError.prototype.constructor = ApiError;

// ---------------------------------------------------------------- config & settings

function props_() {
  return PropertiesService.getScriptProperties();
}

function requireProp_(key) {
  var v = props_().getProperty(key);
  if (!v) throw new ApiError('NOT_CONFIGURED', 'الخادم غير مُهيّأ: ' + key + ' مفقود. شغّل setup() أولًا.');
  return v;
}

function getSettings_() {
  var raw = props_().getProperty('SETTINGS');
  var saved = {};
  if (raw) {
    try { saved = JSON.parse(raw); } catch (e) { saved = {}; }
  }
  var s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  Object.keys(saved).forEach(function (k) {
    if (k === 'fields' && saved.fields && typeof saved.fields === 'object') {
      Object.keys(s.fields).forEach(function (f) { if (saved.fields[f]) s.fields[f] = saved.fields[f]; });
    } else if (k === 'formQuestions' && saved.formQuestions && typeof saved.formQuestions === 'object') {
      Object.keys(s.formQuestions).forEach(function (f) { if (typeof saved.formQuestions[f] === 'string') s.formQuestions[f] = saved.formQuestions[f]; });
    } else if (k in s) {
      s[k] = saved[k];
    }
  });
  return s;
}

function saveSettings_(s) {
  props_().setProperty('SETTINGS', JSON.stringify(s));
}

function apiGetConfig_() {
  var s = getSettings_();
  return {
    config: {
      eventName: s.eventName,
      eventNameEn: s.eventNameEn,
      welcomeMessage: s.welcomeMessage,
      eventLogoUrl: s.eventLogoUrl,
      registrationOpen: !!s.registrationOpen,
      fields: s.fields,
      registrationMode: s.registrationMode,
      formPublicUrl: s.formPublicUrl,
      reportEnabled: !!s.reportEnabled
    }
  };
}

// ---------------------------------------------------------------- storage helpers

function getSpreadsheet_() {
  var id = requireProp_('SPREADSHEET_ID');
  try {
    return SpreadsheetApp.openById(id);
  } catch (e) {
    throw new ApiError('SHEETS_UNAVAILABLE', 'تعذّر الوصول إلى Google Sheets. حاول مرة أخرى بعد قليل.');
  }
}

function getSheet_() {
  var sheet = getSpreadsheet_().getSheetByName(SHEET_NAME);
  if (!sheet) throw new ApiError('SHEETS_UNAVAILABLE', 'ورقة المشاركين غير موجودة. شغّل setup() من جديد.');
  return sheet;
}

function getBadgeFolder_() {
  var id = requireProp_('DRIVE_FOLDER_ID');
  try {
    return DriveApp.getFolderById(id);
  } catch (e) {
    throw new ApiError('DRIVE_UNAVAILABLE', 'تعذّر الوصول إلى مجلد Google Drive (تحقّق من الصلاحيات).');
  }
}

function getAssetsFolder_() {
  var id = props_().getProperty('ASSETS_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* recreate below */ }
  }
  var folder = getBadgeFolder_().createFolder('_assets');
  props_().setProperty('ASSETS_FOLDER_ID', folder.getId());
  return folder;
}

/** Sheets would treat text starting with = + - @ as a formula; store it as literal text. */
function safeCell_(v) {
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

/** Like safeCell_, and phone numbers always as text: otherwise Sheets drops the leading 0. */
function cellFor_(key, v) {
  if (key === 'phone' && v !== '' && v !== null && v !== undefined) return "'" + String(v).replace(/^'/, '');
  return safeCell_(v);
}

function rowToRecord_(row, rowIndex) {
  var r = { rowIndex: rowIndex };
  FIELD_KEYS.forEach(function (k, i) { r[k] = row[i]; });
  ['participantId', 'fullName', 'email', 'phone', 'organization', 'badgeUrl', 'status', 'fileId',
    'accessToken', 'verifyToken', 'requestId', 'nameKey', 'error', 'source', 'role'].forEach(function (k) {
    r[k] = r[k] === null || r[k] === undefined ? '' : String(r[k]);
  });
  return r;
}

function recordToRow_(rec) {
  return FIELD_KEYS.map(function (k) {
    var v = rec[k];
    if (v === undefined || v === null) return '';
    return cellFor_(k, v);
  });
}

function readAllRecords_(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var values = sheet.getRange(2, 1, last - 1, HEADERS.length).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    if (values[i][0] === '' || values[i][0] === null) continue;
    out.push(rowToRecord_(values[i], i + 2));
  }
  return out;
}

function findRowById_(sheet, participantId) {
  var last = sheet.getLastRow();
  if (last < 2) return -1;
  var cell = sheet.getRange(2, 1, last - 1, 1).createTextFinder(participantId).matchEntireCell(true).findNext();
  return cell ? cell.getRow() : -1;
}

function getRecordById_(participantId) {
  var sheet = getSheet_();
  var row = findRowById_(sheet, participantId);
  if (row < 0) return null;
  return rowToRecord_(sheet.getRange(row, 1, 1, HEADERS.length).getValues()[0], row);
}

function findRecordByColumn_(key, value) {
  var sheet = getSheet_();
  var last = sheet.getLastRow();
  if (last < 2 || !value) return null;
  var col = FIELD_KEYS.indexOf(key) + 1;
  var cell = sheet.getRange(2, col, last - 1, 1).createTextFinder(value).matchEntireCell(true).findNext();
  if (!cell) return null;
  var row = cell.getRow();
  return rowToRecord_(sheet.getRange(row, 1, 1, HEADERS.length).getValues()[0], row);
}

/** Update some fields of a participant row, under the script lock. */
function updateRecord_(participantId, patch) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new ApiError('BUSY', 'الخادم مشغول، حاول بعد لحظات.');
  try {
    var sheet = getSheet_();
    var row = findRowById_(sheet, participantId);
    if (row < 0) throw new ApiError('NOT_FOUND', 'المشارك غير موجود.');
    patch.updatedAt = new Date();
    Object.keys(patch).forEach(function (k) {
      var col = FIELD_KEYS.indexOf(k) + 1;
      if (col > 0) sheet.getRange(row, col).setValue(cellFor_(k, patch[k] === undefined ? '' : patch[k]));
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------- small utilities

function token_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function isToken_(t) {
  return typeof t === 'string' && /^[a-f0-9]{64}$/.test(t);
}

function bytesToHex_(bytes) {
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}

function todayKey_(date) {
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function iso_(d) {
  return d instanceof Date ? d.toISOString() : (d ? String(d) : '');
}

// ---------------------------------------------------------------- one-time setup

/**
 * Run once from the Apps Script editor (select "setup" and press Run).
 * Safe to run again: it keeps existing data and only fills in what is missing.
 */
function setup() {
  var p = props_();
  var report = [];

  // Spreadsheet
  var ss;
  var ssId = p.getProperty('SPREADSHEET_ID');
  if (ssId) {
    ss = SpreadsheetApp.openById(ssId);
    report.push('Spreadsheet: using existing ' + ss.getUrl());
  } else {
    ss = SpreadsheetApp.create('Event Registrations - Participants');
    p.setProperty('SPREADSHEET_ID', ss.getId());
    report.push('Spreadsheet: created ' + ss.getUrl());
  }
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    var def = ss.getSheetByName('Sheet1') || ss.getSheetByName('Feuille 1') || ss.getSheetByName('ورقة1');
    if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
  }
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#257C41').setFontColor('#ffffff');
  sheet.setFrozenRows(1);
  sheet.getRange(2, 6, sheet.getMaxRows() - 1, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  sheet.getRange(2, 15, sheet.getMaxRows() - 1, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  sheet.getRange(2, 17, sheet.getMaxRows() - 1, 1).setNumberFormat('yyyy-mm-dd hh:mm:ss');
  sheet.hideColumns(VISIBLE_COLUMNS + 1, TECH_COLUMNS);
  sheet.getRange(2, 4, sheet.getMaxRows() - 1, 1).setNumberFormat('@');
  report.push('Phone numbers repaired (leading 0 restored): ' + repairPhones_(sheet));
  sheet.setColumnWidth(2, 220);
  sheet.setColumnWidth(7, 280);

  getReportSheet_(ss);
  report.push('Reports sheet: ready');

  // Drive folder
  var folderId = p.getProperty('DRIVE_FOLDER_ID');
  var folder;
  if (folderId) {
    folder = DriveApp.getFolderById(folderId);
    report.push('Drive folder: using existing ' + folder.getUrl());
  } else {
    folder = DriveApp.createFolder('Event Badges (PDF)');
    p.setProperty('DRIVE_FOLDER_ID', folder.getId());
    report.push('Drive folder: created ' + folder.getUrl());
  }

  // Settings and counter
  if (!p.getProperty('SETTINGS')) saveSettings_(getSettings_());
  if (!p.getProperty('ID_COUNTER')) p.setProperty('ID_COUNTER', '0');

  // Admin password
  var plain = p.getProperty('ADMIN_PASSWORD');
  if (plain) {
    if (plain.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
    setAdminPassword_(plain);
    p.deleteProperty('ADMIN_PASSWORD');
    report.push('Admin password: hashed and stored; plain ADMIN_PASSWORD property removed.');
  } else if (!p.getProperty('ADMIN_PASSWORD_HASH')) {
    report.push('WARNING: no admin password. Add script property ADMIN_PASSWORD and run setup() again.');
  } else {
    report.push('Admin password: already set.');
  }

  // Renderer. If no secret was provided, generate one here: copy it from Script properties into
  // RENDER_SECRET on Vercel (it is never logged).
  if (!p.getProperty('RENDER_SECRET')) {
    p.setProperty('RENDER_SECRET', token_());
    report.push('RENDER_SECRET generated: copy its value from Project Settings > Script properties to Vercel.');
  }
  var url = p.getProperty('RENDER_URL');
  var secret = p.getProperty('RENDER_SECRET');
  if (!url || !secret) {
    report.push('WARNING: RENDER_URL and/or RENDER_SECRET missing. Badges cannot be generated yet.');
  } else {
    try {
      var health = JSON.parse(UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true }).getContentText());
      report.push('Renderer: reachable; secret configured on Vercel = ' + health.secretConfigured);
    } catch (e) {
      report.push('WARNING: renderer not reachable at ' + url + ' (' + e + ')');
    }
  }
  console.log(report.join('\n'));
  return report.join('\n');
}

/** Phones saved before they were stored as text became numbers without their leading 0 (0561… -> 561…). */
function repairPhones_(sheet) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var range = sheet.getRange(2, 4, last - 1, 1);
  var values = range.getValues();
  var fixed = 0;
  var out = values.map(function (r) {
    var v = r[0];
    if (v === '' || v === null) return [''];
    // A number, or text after the column was set to text: "561550676" was "0561550676".
    var t = typeof v === 'number' ? String(Math.round(v)) : String(v).trim();
    if (/^[1-9]\d{7,8}$/.test(t)) { fixed++; t = '0' + t; }
    return [cellFor_('phone', t)];
  });
  range.setValues(out);
  return fixed;
}

/** Optional: run from the editor to check the whole chain with a real test badge (saved in Drive, not in the sheet). */
function testRenderFromEditor() {
  var blob = renderBadgePdf_('Tahar Touhami', 'TEST-0000');
  var file = getBadgeFolder_().createFile(blob.setName('TEST_Badge_Tahar_Touhami.pdf'));
  console.log('Test badge created: ' + file.getUrl());
}
