/**
 * Badge generation: calls the renderer (Vercel /api/render-badge), stores the PDF in Drive,
 * and records the result in the sheet. A failure never deletes the registration: the row is
 * marked Failed with the reason and can be regenerated.
 */

function badgeFileName_(rec) {
  var name = String(rec.fullName || '').replace(/[\\\/:*?"<>|#%{}~&]+/g, '').replace(/\s+/g, '_');
  return 'Badge_' + rec.participantId + '_' + name + '.pdf';
}

/**
 * Generate (or regenerate) the badge for one participant and return the updated record.
 * Only one generation per participant runs at a time; a concurrent caller waits for its result.
 */
function generateAndStoreBadge_(participantId) {
  var cache = CacheService.getScriptCache();
  var key = 'gen_' + participantId;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new ApiError('BUSY', 'الخادم مشغول، حاول بعد لحظات.');
  var mine = false;
  try {
    if (!cache.get(key)) {
      cache.put(key, '1', 180);
      mine = true;
    }
  } finally {
    lock.releaseLock();
  }
  if (!mine) return waitForBadge_(participantId, 90);

  try {
    var rec = getRecordById_(participantId);
    if (!rec) throw new ApiError('NOT_FOUND', 'المشارك غير موجود.');

    var blob;
    try {
      blob = renderBadgePdf_(rec.fullName, rec.participantId);
    } catch (e) {
      updateRecord_(participantId, { status: STATUS.FAILED, error: 'Render: ' + errText_(e) });
      return getRecordById_(participantId);
    }

    try {
      var folder = getBadgeFolder_();
      var file = folder.createFile(blob.setName(badgeFileName_(rec)));
      file.setDescription('Participant badge ' + rec.participantId);
      if (rec.fileId && rec.fileId !== file.getId()) {
        try { DriveApp.getFileById(rec.fileId).setTrashed(true); } catch (ignore) { /* old file already gone */ }
      }
      updateRecord_(participantId, { status: STATUS.GENERATED, fileId: file.getId(), badgeUrl: file.getUrl(), error: '' });
    } catch (e) {
      updateRecord_(participantId, { status: STATUS.FAILED, error: 'Drive: ' + errText_(e) });
    }
    return getRecordById_(participantId);
  } finally {
    cache.remove(key);
  }
}

function waitForBadge_(participantId, seconds) {
  var until = Date.now() + seconds * 1000;
  var rec = getRecordById_(participantId);
  while (rec && rec.status === STATUS.PENDING && Date.now() < until) {
    Utilities.sleep(1500);
    rec = getRecordById_(participantId);
  }
  return rec;
}

function errText_(e) {
  var msg = e && e.message ? e.message : String(e);
  return msg.length > 300 ? msg.substring(0, 300) : msg;
}

/** Returns the active custom template as base64, or '' to use the renderer's built-in template. */
function templateBase64_() {
  var id = getSettings_().templateFileId;
  if (!id) return '';
  var file;
  try {
    file = DriveApp.getFileById(id);
  } catch (e) {
    throw new Error('Missing badge template (Drive file ' + id + ' not found). Restore or reset the template.');
  }
  return Utilities.base64Encode(file.getBlob().getBytes());
}

/**
 * Calls the renderer. Retries on network errors / 5xx / 429; fails fast on 4xx.
 * @return {GoogleAppsScript.Base.Blob} application/pdf
 */
function renderBadgePdf_(fullName, participantId, templateB64) {
  var url = props_().getProperty('RENDER_URL');
  var secret = props_().getProperty('RENDER_SECRET');
  if (!url || !secret) throw new Error('Renderer not configured (RENDER_URL / RENDER_SECRET).');

  var payload = { name: fullName, participantId: participantId };
  var tpl = templateB64 === undefined ? templateBase64_() : templateB64;
  if (tpl) payload.templateBase64 = tpl;

  var lastError = '';
  for (var attempt = 1; attempt <= 3; attempt++) {
    var resp;
    try {
      resp = UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json',
        headers: { 'x-render-secret': secret },
        payload: JSON.stringify(payload),
        muteHttpExceptions: true,
        followRedirects: true
      });
    } catch (e) {
      lastError = 'network: ' + errText_(e);
      Utilities.sleep(1000 * attempt);
      continue;
    }
    var code = resp.getResponseCode();
    if (code === 200) {
      var blob = resp.getBlob();
      var bytes = blob.getBytes();
      if (bytes.length > 4 && bytes[0] === 37 && bytes[1] === 80 && bytes[2] === 68 && bytes[3] === 70) { // %PDF
        return Utilities.newBlob(bytes, 'application/pdf');
      }
      lastError = 'renderer returned a non-PDF response';
    } else {
      var detail = '';
      try { var j = JSON.parse(resp.getContentText()); detail = (j.code || '') + ' ' + (j.error || ''); } catch (ignore) { detail = 'HTTP ' + code; }
      lastError = 'HTTP ' + code + ' ' + detail;
      if (code >= 400 && code < 500 && code !== 408 && code !== 429) break; // not retryable
    }
    Utilities.sleep(1000 * attempt);
  }
  throw new Error(lastError || 'renderer failed');
}

function readBadgeBase64_(fileId) {
  try {
    return Utilities.base64Encode(DriveApp.getFileById(fileId).getBlob().getBytes());
  } catch (e) {
    throw new ApiError('DRIVE_UNAVAILABLE', 'تعذّر قراءة ملف البادج من Google Drive.');
  }
}
