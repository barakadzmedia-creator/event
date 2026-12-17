// In-memory stand-ins for the Google services used by google-apps-script/*.gs, and a loader that runs
// the real .gs files against them. Used by the test suite and by the local backend for UI testing.
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function createEmulator() {
  // ---------------------------------------------------------------- Google service stand-ins
  const toSigned = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
  const toBuf = (arr) => Buffer.from(arr.map((b) => (b < 0 ? b + 256 : b)));

  class Blob {
    constructor(bytes, type = "application/octet-stream", name = "") { this.bytes = bytes; this.type = type; this.name = name; }
    getBytes() { return this.bytes.slice(); }
    setName(n) { this.name = n; return this; }
    getName() { return this.name; }
    setContentType(t) { this.type = t; return this; }
    getContentType() { return this.type; }
    getDataAsString() { return toBuf(this.bytes).toString("utf8"); }
  }

  class Sheet {
    constructor(name) { this.name = name; this.rows = []; this.hidden = []; }
    getLastRow() { return this.rows.length; }
    getMaxRows() { return Math.max(1000, this.rows.length); }
    appendRow(values) { this.rows.push(values.map(stored)); }
    setFrozenRows() {} setFrozenColumns() {} setColumnWidths() {} hideColumns(...a) { this.hidden.push(a); } setColumnWidth() {}
    getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  }
  // Sheets drops a leading apostrophe and keeps the text literally.
  const stored = (v) => (typeof v === "string" && v.startsWith("'") ? { literal: v.slice(1) } : v);
  const read = (v) => (v && typeof v === "object" && "literal" in v ? v.literal : v);
  class Range {
    constructor(s, r, c, nr, nc) { Object.assign(this, { s, r, c, nr, nc }); }
    cell(i, j) { const row = (this.s.rows[this.r - 1 + i] ||= []); return [row, this.c - 1 + j]; }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) { const a = []; for (let j = 0; j < this.nc; j++) { const [row, k] = this.cell(i, j); a.push(read(row[k]) ?? ""); } out.push(a); }
      return out;
    }
    setValues(vs) { vs.forEach((rv, i) => rv.forEach((v, j) => { const [row, k] = this.cell(i, j); row[k] = stored(v); })); return this; }
    setValue(v) { const [row, k] = this.cell(0, 0); row[k] = stored(v); return this; }
    setFontWeight() { return this; } setWrap() { return this; } setBackground() { return this; } setFontColor() { return this; } setNumberFormat() { return this; }
    createTextFinder(text) {
      const range = this;
      return { matchEntireCell() { return this; }, findNext() {
        for (let i = 0; i < range.nr; i++) { const [row, k] = range.cell(i, 0); if (String(read(row[k]) ?? "") === text) return { getRow: () => range.r + i }; }
        return null;
      } };
    }
  }
  const spreadsheets = {};
  const SpreadsheetApp = {
    create(name) { const id = "ss_" + crypto.randomUUID(); const ss = makeSS(id, name); spreadsheets[id] = ss; return ss; },
    openById(id) { if (!spreadsheets[id]) throw new Error("not found"); return spreadsheets[id]; },
    flush() {},
  };
  function makeSS(id, name) {
    const sheets = { Sheet1: new Sheet("Sheet1") };
    return {
      getId: () => id, getUrl: () => `https://docs.google.com/spreadsheets/d/${id}`, getName: () => name,
      getSheetByName: (n) => sheets[n] || null,
      insertSheet: (n) => (sheets[n] = new Sheet(n)),
      getSheets: () => Object.values(sheets),
      deleteSheet: (s) => delete sheets[s.name],
      _sheets: sheets,
    };
  }
  const files = {}, folders = {};
  let driveFail = false;
  function makeFolder(name) {
    const id = "fo_" + crypto.randomUUID();
    const f = { id, name, getId: () => id, getUrl: () => `https://drive.google.com/drive/folders/${id}`,
      createFile(blob) {
        if (driveFail) throw new Error("Access denied: DriveApp");
        const fid = "fi_" + crypto.randomUUID();
        const file = { id: fid, blob, parent: id, trashed: false, sharing: null, getId: () => fid, getName: () => blob.getName(),
          getUrl: () => `https://drive.google.com/file/d/${fid}/view`, getBlob: () => blob, setTrashed(t) { this.trashed = t; },
          setDescription() {}, setSharing(a) { this.sharing = a; } };
        files[fid] = file; return file;
      },
      createFolder: (n) => makeFolder(n) };
    folders[id] = f; return f;
  }
  const DriveApp = {
    createFolder: makeFolder,
    getFolderById(id) { if (!folders[id]) throw new Error("no folder"); return folders[id]; },
    getFileById(id) { if (!files[id] || files[id].trashed) throw new Error("no file"); return files[id]; },
    Access: { ANYONE_WITH_LINK: "ANYONE_WITH_LINK" }, Permission: { VIEW: "VIEW" },
  };
  const store = {};
  const PropertiesService = { getScriptProperties: () => ({
    getProperty: (k) => (k in store ? store[k] : null), setProperty: (k, v) => { store[k] = String(v); },
    setProperties: (o) => Object.entries(o).forEach(([k, v]) => (store[k] = String(v))), deleteProperty: (k) => delete store[k],
  }) };
  const cacheData = {};
  const CacheService = { getScriptCache: () => ({
    get: (k) => cacheData[k] ?? null, put: (k, v) => { cacheData[k] = String(v); }, remove: (k) => delete cacheData[k],
  }) };
  let lockHeld = false, maxLockDepth = 0;
  const LockService = { getScriptLock: () => ({
    tryLock() { if (lockHeld) throw new Error("Lock re-entered: nested lock would deadlock"); lockHeld = true; maxLockDepth = 1; return true; },
    waitLock() { this.tryLock(); }, releaseLock() { lockHeld = false; },
  }) };
  let fetchCount = 0;
  const UrlFetchApp = { fetch(url, opt = {}) {
    fetchCount++;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "uf-"));
    const body = path.join(tmp, "body"), out = path.join(tmp, "out"), hdr = path.join(tmp, "hdr");
    const args = ["-s", "--noproxy", "*", "-o", out, "-D", hdr, "-w", "%{http_code}", "-X", (opt.method || "get").toUpperCase()];
    if (opt.payload) { fs.writeFileSync(body, opt.payload); args.push("--data-binary", "@" + body, "-H", "Content-Type: " + (opt.contentType || "text/plain")); }
    for (const [k, v] of Object.entries(opt.headers || {})) args.push("-H", `${k}: ${v}`);
    const r = spawnSync("curl", [...args, url], { encoding: "utf8" });
    const code = Number(r.stdout);
    if (!code) throw new Error("Address unavailable: " + url);
    const data = fs.readFileSync(out);
    const ct = /content-type:\s*([^\r\n;]+)/i.exec(fs.readFileSync(hdr, "utf8"))?.[1] || "";
    return { getResponseCode: () => code, getContentText: () => data.toString("utf8"), getBlob: () => new Blob(toSigned(data), ct) };
  } };
  const Utilities = {
    getUuid: () => crypto.randomUUID(),
    base64Encode: (bytes) => toBuf(bytes).toString("base64"),
    base64Decode: (s) => toSigned(Buffer.from(s, "base64")),
    computeDigest: (_alg, s) => toSigned(crypto.createHash("sha256").update(s, "utf8").digest()),
    DigestAlgorithm: { SHA_256: "SHA_256" }, Charset: { UTF_8: "UTF_8" },
    sleep: () => {},
    newBlob: (bytes, type, name) => new Blob(bytes, type, name),
    formatDate: (d, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d),
  };
  const sentMail = [];
  let mailQuota = 100;
  const MailApp = {
    sendEmail(o) { if (mailQuota < 1) throw new Error("Service invoked too many times for one day: email."); mailQuota--; sentMail.push(o); },
    getRemainingDailyQuota: () => mailQuota,
  };
  const triggers = [];
  const ScriptApp = {
    getProjectTriggers: () => triggers.slice(),
    deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
    newTrigger: (fn) => ({ forForm: (form) => ({ onFormSubmit: () => ({ create: () => { const t = { fn, form, getHandlerFunction: () => fn }; triggers.push(t); return t; } }) }) }),
  };
  const forms = {};
  const FormApp = {
    openById(id) { if (!forms[id]) throw new Error("No item with the given ID could be found, or you do not have permission to access it."); return forms[id]; },
  };
  const ContentService = { MimeType: { JSON: "JSON" }, createTextOutput: (s) => ({ setMimeType() { return this; }, content: s }) };
  const Session = { getScriptTimeZone: () => "Africa/Algiers" };

  const ctx = vm.createContext({ MailApp, ScriptApp, FormApp, SpreadsheetApp, DriveApp, PropertiesService, CacheService, LockService, UrlFetchApp,
    Utilities, ContentService, Session, console: { log() {}, error() {} }, Date, JSON, Math, Object, String, Array, Error, parseInt, isNaN });
  for (const f of ["ReportForm.gs", "Code.gs", "Registration.gs", "BadgeGenerator.gs", "Verification.gs", "Admin.gs", "FormIntegration.gs"]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, "google-apps-script", f), "utf8"), ctx, { filename: f });
  }
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).content);


  return {
    post, ctx, store, sentMail, triggers, forms,
    setMailQuota: (n) => { mailQuota = n; }, files, spreadsheets, read, toBuf,
    setDriveFail: (v) => { driveFail = v; },
    get fetchCount() { return fetchCount; },
    get lockHeld() { return lockHeld; },
    get maxLockDepth() { return maxLockDepth; },
  };
}
