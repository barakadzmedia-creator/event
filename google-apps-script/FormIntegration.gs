/**
 * Registration through a Google Form.
 *
 * Flow: participant submits the form -> onFormSubmitRegistration (installable trigger) ->
 * same validation, lock, ID and duplicate rules as the web registration -> badge PDF -> email with the
 * PDF attached and a private link to the badge page. Nothing in the form itself is changed.
 *
 * Setup: put the form's edit URL (or ID) in script property FORM_ID, set PUBLIC_APP_URL, then run connectForm().
 * The script owner must be an editor of the form.
 */

var FORM_HANDLER = 'onFormSubmitRegistration';

// How questions are recognised when no title is configured in settings.formQuestions.
var QUESTION_PATTERNS = {
  fullName: /(الاسم\s*(الكامل|الثلاثي|و\s*اللقب)|اللقب\s*و\s*الاسم|full\s*name|nom\s*(et|&)\s*pr[ée]nom|pr[ée]nom\s*(et|&)\s*nom|nom\s*complet)/i,
  firstName: /^\s*(الاسم|first\s*name|pr[ée]nom)\s*[:*]?\s*$/i,
  lastName: /^\s*(اللقب|last\s*name|family\s*name|surname|nom)\s*[:*]?\s*$/i,
  email: /(البريد|بريد|e-?mail|courriel)/i,
  phone: /(الهاتف|هاتف|جوال|رقم\s*ال(هاتف|جوال)|phone|t[ée]l[ée]phone|mobile)/i,
  organization: /(المؤسسة|مؤسسة|الجامعة|جامعة|organi[sz]ation|universit|[ée]tablissement)/i
};

/**
 * If only the public link id is known (FORM_PUBLIC_ID = the part after /forms/d/e/), find the form among
 * the Google Forms this account can open and store its edit id in FORM_ID.
 */
function findFormByPublicId_() {
  var pub = props_().getProperty('FORM_PUBLIC_ID');
  if (!pub) return '';
  var it = DriveApp.getFilesByType(MimeType.GOOGLE_FORMS);
  while (it.hasNext()) {
    var f = it.next();
    try {
      if (FormApp.openById(f.getId()).getPublishedUrl().indexOf(pub) >= 0) {
        props_().setProperty('FORM_ID', f.getId());
        return f.getId();
      }
    } catch (e) { /* not editable by this account */ }
  }
  return '';
}

function formIdFromProp_() {
  var raw = props_().getProperty('FORM_ID') || findFormByPublicId_();
  if (!raw) throw new Error('Form not found: set FORM_ID to the form EDIT link, and make sure this Google account is an editor of the form.');
  var m = raw.match(/\/forms\/d\/([A-Za-z0-9_-]{20,})/);
  if (m && m[1] !== 'e') return m[1];
  if (/\/forms\/d\/e\//.test(raw)) throw new Error('FORM_ID is the public link (/d/e/...). Use the EDIT link of the form (/forms/d/<id>/edit).');
  if (/^[A-Za-z0-9_-]{20,}$/.test(raw)) return raw;
  throw new Error('Script property FORM_ID is missing or not a form edit URL.');
}

/** Maps each field to the title of the question that holds it. */
function detectQuestions_(titles, configured) {
  var map = {};
  Object.keys(QUESTION_PATTERNS).forEach(function (field) {
    var want = configured && configured[field];
    if (want) {
      map[field] = titles.indexOf(want) >= 0 ? want : '';
      return;
    }
    for (var i = 0; i < titles.length; i++) {
      var used = Object.keys(map).some(function (f) { return map[f] === titles[i]; });
      if (!used && QUESTION_PATTERNS[field].test(titles[i])) { map[field] = titles[i]; break; }
    }
    if (!map[field]) map[field] = '';
  });
  if (map.fullName) { map.firstName = ''; map.lastName = ''; }
  return map;
}

/**
 * Run once from the editor after setting FORM_ID. Safe to run again (replaces the trigger).
 * Logs which question is used for each field.
 */
function connectForm() {
  var form = FormApp.openById(formIdFromProp_());
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === FORM_HANDLER) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger(FORM_HANDLER).forForm(form).onFormSubmit().create();

  var titles = form.getItems().map(function (it) { return it.getTitle(); });
  var s = getSettings_();
  var map = detectQuestions_(titles, s.formQuestions);
  s.registrationMode = 'form';
  s.formPublicUrl = form.getPublishedUrl();
  s.registrationOpen = form.isAcceptingResponses();
  saveSettings_(s);

  var report = [
    'Form connected: ' + form.getTitle(),
    'Public link (for the QR code): ' + s.formPublicUrl,
    'Questions found: ' + titles.join(' | '),
    'Full name  <- ' + (map.fullName || (map.firstName && map.lastName ? map.firstName + ' + ' + map.lastName : 'NOT FOUND')),
    'Email      <- ' + (form.collectsEmail() ? 'collected email addresses (form setting)' : (map.email || 'NOT FOUND')),
    'Phone      <- ' + (map.phone || '(none)'),
    'Organization <- ' + (map.organization || '(none)')
  ];
  if (!map.fullName && !(map.firstName && map.lastName)) report.push('WARNING: add a required short-answer question titled "الاسم الكامل", or set its title in settings.');
  if (!form.collectsEmail() && !map.email) report.push('WARNING: no email: participants will not receive the badge by email. Turn on "Collect email addresses" or add an email question.');
  if (!props_().getProperty('PUBLIC_APP_URL')) report.push('WARNING: set script property PUBLIC_APP_URL (your Vercel URL) so emails contain the badge link.');
  report.push('Remaining email quota today: ' + MailApp.getRemainingDailyQuota());
  console.log(report.join('\n'));
  return report.join('\n');
}

/** Installable trigger: one form submission. Never throws (errors go to the "Form Errors" sheet). */
function onFormSubmitRegistration(e) {
  var response = e && e.response;
  if (!response) return;
  var answers = {};
  try {
    response.getItemResponses().forEach(function (ir) {
      var v = ir.getResponse();
      answers[ir.getItem().getTitle()] = Array.isArray(v) ? v.join(', ') : String(v === null || v === undefined ? '' : v);
    });
    processFormResponse_(answers, response.getRespondentEmail ? response.getRespondentEmail() : '', response.getId());
  } catch (err) {
    logFormError_(response.getId(), answers, err);
  }
}

/** Also used by tests. Returns the final record. */
function processFormResponse_(answers, respondentEmail, responseId) {
  var settings = getSettings_();
  var map = detectQuestions_(Object.keys(answers), settings.formQuestions);
  var name = map.fullName ? answers[map.fullName] : [answers[map.firstName] || '', answers[map.lastName] || ''].join(' ');
  var req = {
    fullName: name,
    email: respondentEmail || (map.email ? answers[map.email] : ''),
    phone: map.phone ? answers[map.phone] : '',
    organization: map.organization ? answers[map.organization] : ''
  };
  // The form decides which questions are required; only the name is mandatory here.
  var formSettings = JSON.parse(JSON.stringify(settings));
  formSettings.fields = { email: 'optional', phone: 'optional', organization: 'optional' };
  var input = validateRegistration_(req, formSettings);

  var result;
  try {
    result = registerParticipant_(input, 'form-' + responseId, settings, 'form');
  } catch (err) {
    // Same email submitted again: send the existing badge back to that same address.
    if (err instanceof ApiError && err.code === 'DUPLICATE' && err.details.field === 'email') {
      var prev = ensureBadge_(getRecordById_(err.details.participantId));
      var recent = prev.emailedAt instanceof Date && Date.now() - prev.emailedAt.getTime() < 10 * 60 * 1000;
      if (prev.status === STATUS.GENERATED && !recent) emailBadge_(prev, true);
      return getRecordById_(prev.participantId);
    }
    throw err;
  }
  var rec = ensureBadge_(result.record);
  if (rec.status === STATUS.GENERATED && !rec.emailedAt) emailBadge_(rec, false);
  return getRecordById_(rec.participantId);
}

function emailBadge_(rec, isResend) {
  var settings = getSettings_();
  if (!settings.emailBadge || !rec.email) return;
  if (MailApp.getRemainingDailyQuota() < 1) {
    updateRecord_(rec.participantId, { error: 'Email: daily quota reached; participant can use the badge lookup page' });
    return;
  }
  var app = (props_().getProperty('PUBLIC_APP_URL') || '').replace(/\/+$/, '');
  var link = app ? app + '/badge/' + rec.accessToken : '';
  var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var html =
    '<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;color:#1F5E33;line-height:1.7">' +
    '<p>مرحبًا ' + esc(rec.fullName) + '،</p>' +
    '<p>' + (isResend ? 'أنت مسجّل مسبقًا في ' : 'تم تسجيلك بنجاح في ') + '<b>' + esc(settings.eventName) + '</b>.</p>' +
    '<p>رقم المشارك: <b dir="ltr">' + esc(rec.participantId) + '</b></p>' +
    '<p>تجد بادج المشاركة مرفقًا بهذه الرسالة بصيغة PDF.</p>' +
    (link ? '<p><a href="' + esc(link) + '" style="display:inline-block;background:#257C41;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">فتح صفحة البادج</a></p>' : '') +
    '<p style="color:#4b6152;font-size:13px">لا تشارك هذا الرابط: هو خاص بك.</p></div>';
  try {
    MailApp.sendEmail({
      to: rec.email,
      subject: 'بادج المشاركة — ' + settings.eventName,
      htmlBody: html,
      name: settings.eventName,
      attachments: [DriveApp.getFileById(rec.fileId).getBlob().setName(badgeFileName_(rec))]
    });
    updateRecord_(rec.participantId, { emailedAt: new Date() });
  } catch (err) {
    updateRecord_(rec.participantId, { error: 'Email: ' + errText_(err) });
  }
}

function logFormError_(responseId, answers, err) {
  var reason = err instanceof ApiError
    ? err.code + ': ' + err.message + (err.details && err.details.fields ? ' ' + JSON.stringify(err.details.fields) : '')
    : errText_(err);
  console.error('Form submission ' + responseId + ' rejected: ' + reason);
  try {
    var ss = getSpreadsheet_();
    var sh = ss.getSheetByName('Form Errors') || ss.insertSheet('Form Errors');
    if (sh.getLastRow() === 0) sh.appendRow(['Time', 'Response ID', 'Reason', 'Answers']);
    sh.appendRow([new Date(), responseId, safeCell_(reason), safeCell_(JSON.stringify(answers))]);
  } catch (ignore) { /* logging must never break the trigger */ }
}

/** Keeps the form's "accepting responses" switch in step with the admin setting. */
function syncFormOpen_(open) {
  if (!props_().getProperty('FORM_ID')) return '';
  try {
    FormApp.openById(formIdFromProp_()).setAcceptingResponses(!!open);
    return '';
  } catch (e) {
    return 'تعذّر تحديث حالة الاستمارة: ' + errText_(e);
  }
}
