// Runs the real Apps Script files (google-apps-script/*.gs) in Node against in-memory stand-ins for
// Sheets, Drive, Properties, Cache and Lock, and against the REAL renderer over HTTP.
// It checks the backend logic end to end; it does not replace a test on your Google account.
//
// Usage: node scripts/test-gas.mjs   (starts the local render server itself)
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createEmulator } from "./gas-emulator.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SECRET = "gas-test-secret-gas-test-secret-000001";
const PORT = 8799;
const OUT = process.argv[2] || path.join(ROOT, "test-output");
fs.mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- start renderer
const server = spawn(process.execPath, [path.join(ROOT, "scripts/render-server.mjs")], {
  env: { ...process.env, RENDER_SECRET: SECRET, PORT: String(PORT) },
  stdio: ["ignore", "pipe", "inherit"],
});
server.once("exit", (code) => { if (code) { console.error("render server could not start (port " + PORT + " busy?)"); process.exit(1); } });
await new Promise((ok) => server.stdout.once("data", ok));

const emu = createEmulator();
const { post, store, files, spreadsheets, read, toBuf, sentMail, triggers, forms } = emu;
const setDriveFail = emu.setDriveFail;

// ---------------------------------------------------------------- tests
let pass = 0, fail = 0;
function check(name, cond, extra = "") { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); }
const sheetRows = () => Object.values(spreadsheets)[0]._sheets.Participants.rows.slice(1);

store.RENDER_URL = `http://127.0.0.1:${PORT}/api/render-badge`;
store.RENDER_SECRET = SECRET;
store.ADMIN_PASSWORD = "correct-horse-battery";
// The first block of tests is the plain registration (no committee report); the report has its own tests below.
store.SETTINGS = JSON.stringify({ reportEnabled: false });
const report = emu.ctx.setup();
check("setup creates sheet, folder, hashes password", !!store.SPREADSHEET_ID && !!store.DRIVE_FOLDER_ID && !!store.ADMIN_PASSWORD_HASH && !("ADMIN_PASSWORD" in store), report.split("\n").pop());
check("headers written", JSON.stringify(Object.values(spreadsheets)[0]._sheets.Participants.rows[0].slice(0, 8)) === JSON.stringify(["Participant ID", "Full Name", "Email", "Phone", "Wilaya", "Registration Date", "Badge PDF URL", "Badge Status"]));

// The registration page sends: full name, role (الصفة), wilaya, phone.
const R = (fullName, phone, extra = {}) => post({ action: "register", fullName, role: "عضو لجنة الشباب", wilaya: "16 - الجزائر", phone, ...extra });
const cfg = post({ action: "getConfig" });
check("getConfig", cfg.ok && cfg.config.registrationOpen === true && cfg.config.eventName.length > 0);

const r1 = R("  tahar   TOUHAMI ", "+213 555 12 34 56", { requestId: "req-aaaaaaaaaaaaaaaa-1", role: "  مسؤول   لجنة الشباب ", wilaya: "66 - مسعد", email: "ignored@example.com" });
check("register -> badge generated", r1.ok && r1.participant.badgeStatus === "Generated", JSON.stringify(r1.participant ?? r1));
check("ID format", r1.participant?.participantId === "BRK26-0001");
check("name kept as typed (mixed case)", r1.participant?.fullName === "tahar TOUHAMI" || r1.participant?.fullName === "Tahar Touhami", r1.participant?.fullName);
check("file name convention", /^Badge_BRK26-0001_.+\.pdf$/.test(r1.participant?.fileName || ""), r1.participant?.fileName);
let row = sheetRows()[0];
check("sheet row saved", read(row[0]) === "BRK26-0001" && read(row[2]) === "" && read(row[3]) === "+213555123456" && read(row[4]) === "66 - مسعد" && read(row[17]) === "مسؤول لجنة الشباب" && read(row[7]) === "Generated" && String(read(row[6])).includes("drive.google.com"), JSON.stringify(row.map(read)));
check("phone stored as literal text (not a formula)", typeof row[3] === "object" && row[3].literal === "+213555123456");
const f1 = Object.values(files)[0];
check("PDF stored in Drive", f1 && toBuf(f1.blob.getBytes()).subarray(0, 5).toString() === "%PDF-");
fs.writeFileSync(path.join(OUT, r1.participant.fileName), toBuf(f1.blob.getBytes()));

const r1b = R("Tahar Touhami", "0555123456", { requestId: "req-aaaaaaaaaaaaaaaa-1" });
check("same requestId retried -> same participant, no new row", r1b.ok && r1b.participant.participantId === "BRK26-0001" && sheetRows().length === 1);

const dupPhone = R("Someone Else", "0555 12 34 56", { requestId: "req-bbbbbbbbbbbbbbbb-3" });
check("duplicate phone (local vs +213) rejected", !dupPhone.ok && dupPhone.code === "DUPLICATE");

const bad = post({ action: "register", fullName: "Ta3har 99", role: "  ", wilaya: "65 - مسعد", phone: "abc" });
check("validation errors returned per field", !bad.ok && bad.code === "VALIDATION" && ["fullName", "role", "wilaya", "phone"].every((k) => bad.details.fields[k]), JSON.stringify(bad.details));
const missing = post({ action: "register", fullName: "Late Comer" });
check("role, wilaya and phone all required", !missing.ok && ["role", "wilaya", "phone"].every((k) => missing.details.fields[k]));

const r2 = R("طاهر تهامي", "٠٦٦١٠٠٠٠٠٢", { requestId: "req-cccccccccccccccc-4", role: "=HYPERLINK(\"http://evil\") عضو" });
check("Arabic name registered + badge", r2.ok && r2.participant.participantId === "BRK26-0002" && r2.participant.badgeStatus === "Generated");
row = sheetRows()[1];
check("formula injection neutralised", typeof row[17] === "object" && row[17].literal.startsWith("=HYPERLINK"));
check("Arabic-Indic digits accepted; leading 0 kept as text", typeof row[3] === "object" && row[3].literal === "0661000002");
fs.writeFileSync(path.join(OUT, r2.participant.fileName), toBuf(Object.values(files)[1].blob.getBytes()));

// Renderer down: registration must be kept and marked Failed.
store.RENDER_URL = "http://127.0.0.1:1/api/render-badge";
const r3 = R("Amina Benali", "0661000003", { requestId: "req-dddddddddddddddd-5" });
row = sheetRows()[2];
check("renderer down -> BADGE_FAILED, registration kept", !r3.ok && r3.code === "BADGE_FAILED" && r3.details.participantId === "BRK26-0003" && read(row[7]) === "Failed" && String(read(row[13])).startsWith("Render:"), read(row[13]));
const notReady = post({ action: "getBadge", accessToken: r3.details.accessToken, includePdf: true });
check("download of failed badge refused cleanly", !notReady.ok && notReady.code === "BADGE_NOT_READY");
store.RENDER_URL = `http://127.0.0.1:${PORT}/api/render-badge`;
const retry = post({ action: "retryBadge", accessToken: r3.details.accessToken });
check("participant retry succeeds after renderer is back", retry.ok && retry.participant.badgeStatus === "Generated" && sheetRows().length === 3);

// Drive failure
setDriveFail(true);
const r4 = R("Karim Haddad", "0661000004", { requestId: "req-eeeeeeeeeeeeeeee-6" });
setDriveFail(false);
check("Drive failure -> Failed status with reason", !r4.ok && r4.code === "BADGE_FAILED" && String(read(sheetRows()[3][13])).startsWith("Drive:"));

// Wrong secret on the renderer side
store.RENDER_SECRET = "wrong-secret-wrong-secret-wrong-secret";
const r5 = R("Yacine Mansouri", "0661000005", { requestId: "req-ffffffffffffffff-7" });
check("wrong render secret -> Failed (401, no retries)", !r5.ok && /401/.test(String(read(sheetRows()[4][13]))), read(sheetRows()[4][13]));
store.RENDER_SECRET = SECRET;

// Badge retrieval after refresh
const gb = post({ action: "getBadge", accessToken: r1.participant.accessToken, includePdf: true });
check("getBadge returns the PDF", gb.ok && Buffer.from(gb.pdfBase64, "base64").subarray(0, 5).toString() === "%PDF-");
const gbBad = post({ action: "getBadge", accessToken: "0".repeat(64) });
check("unknown access token rejected", !gbBad.ok && gbBad.code === "INVALID_TOKEN");

// Verification
const v = post({ action: "verify", verifyToken: r1.participant.verifyToken });
check("verify returns name, ID, event, status", v.ok && v.verification.participantId === "BRK26-0001" && v.verification.registrationStatus === "Registered" && !("email" in v.verification));
const vBad = post({ action: "verify", verifyToken: "abc" });
check("invalid verification token rejected", !vBad.ok && vBad.code === "INVALID_TOKEN");

// Admin
const noAuth = post({ action: "adminList", token: "f".repeat(64) });
check("admin API refuses without session", !noAuth.ok && noAuth.code === "UNAUTHORIZED");
const badLogin = post({ action: "adminLogin", password: "nope" });
check("wrong admin password rejected", !badLogin.ok && badLogin.code === "BAD_PASSWORD");
const login = post({ action: "adminLogin", password: "correct-horse-battery" });
check("admin login", login.ok && /^[a-f0-9]{64}$/.test(login.token));
const T = login.token;
const list = post({ action: "adminList", token: T });
check("stats", list.ok && list.stats.total === 5 && list.stats.generated === 3 && list.stats.failed === 2 && list.stats.today === 5, JSON.stringify(list.stats));
check("admin list hides access tokens", list.participants.every((p) => !("accessToken" in p)));
const regen = post({ action: "adminRegenerateFailed", token: T });
const list2 = post({ action: "adminList", token: T });
check("regenerate failed badges", regen.ok && regen.succeeded === 2 && list2.stats.failed === 0 && list2.stats.generated === 5, JSON.stringify(regen));
const oldFile = sheetRows()[0][8];
const one = post({ action: "adminRegenerate", token: T, participantId: "BRK26-0001" });
check("regenerate one badge replaces the old file", one.ok && files[oldFile].trashed && read(sheetRows()[0][8]) !== oldFile && sheetRows().length === 5);
const ab = post({ action: "adminGetBadge", token: T, participantId: "BRK26-0002" });
check("admin downloads a badge", ab.ok && Buffer.from(ab.pdfBase64, "base64").subarray(0, 5).toString() === "%PDF-");
const tr = post({ action: "adminTestRender", token: T, name: "test name" });
check("admin test render", tr.ok && Buffer.from(tr.pdfBase64, "base64").length > 1000 && sheetRows().length === 5);

const saved = post({ action: "adminSaveSettings", token: T, settings: { registrationOpen: false, fields: { email: "required", phone: "hidden", organization: "bogus" }, duplicateKeys: ["email", "name", "x"] } });
check("save settings (invalid values ignored)", saved.ok && saved.settings.fields.organization === "optional" && saved.settings.fields.email === "required" && saved.settings.duplicateKeys.join() === "email,name");
const closed = R("Late Comer", "0661000099");
check("registration closed is enforced", !closed.ok && closed.code === "REGISTRATION_CLOSED");
post({ action: "adminSaveSettings", token: T, settings: { registrationOpen: true } });
const dupName = R("TAHAR touhami", "0661000098");
check("name duplicate key (case/spaces ignored)", !dupName.ok && dupName.code === "DUPLICATE");

// A small stand-in template with the right page size (custom templates are limited to 3 MB).
const { PDFDocument, rgb } = await import("pdf-lib");
const tdoc = await PDFDocument.create();
tdoc.addPage([283.44, 382.56]).drawRectangle({ x: 20, y: 20, width: 243, height: 342, color: rgb(0.9, 0.95, 0.9) });
const tpl = Buffer.from(await tdoc.save()).toString("base64");
const tooBig = post({ action: "adminUploadTemplate", token: T, base64: fs.readFileSync(path.join(ROOT, "server/assets/badge_template.pdf")).toString("base64") });
check("template over 3 MB refused with a clear message", !tooBig.ok && tooBig.code === "VALIDATION", tooBig.error);
const up = post({ action: "adminUploadTemplate", token: T, base64: tpl });
check("custom template validated and activated", up.ok && JSON.parse(store.SETTINGS).templateFileId === up.templateFileId);
const r6 = R("Nour El Houda", "0661000006", { requestId: "req-gggggggggggggggg-8" });
check("registration with custom template", r6.ok && r6.participant.badgeStatus === "Generated");
files[up.templateFileId].trashed = true;
const r7 = R("Missing Template", "0661000007", { requestId: "req-hhhhhhhhhhhhhhhh-9" });
check("missing template -> Failed with clear reason", !r7.ok && /Missing badge template/.test(String(read(sheetRows()[6][13]))));
post({ action: "adminResetTemplate", token: T });
const notPdf = post({ action: "adminUploadTemplate", token: T, base64: Buffer.from("hello").toString("base64") });
check("non-PDF template refused", !notPdf.ok && notPdf.code === "VALIDATION");


// ---------------------------------------------------------------- Google Form registration
const FORM_ID = "1FormEditIdAbcdefghijklmnopqrstuvwxyz0123";
let accepting = true;
forms[FORM_ID] = {
  getTitle: () => "تسجيل المشاركين",
  getItems: () => ["الاسم الكامل", "رقم الهاتف", "الولاية", "المؤسسة / الجامعة"].map((t) => ({ getTitle: () => t })),
  collectsEmail: () => true,
  getPublishedUrl: () => "https://docs.google.com/forms/d/e/PUBLISHED/viewform",
  isAcceptingResponses: () => accepting,
  setAcceptingResponses(v) { accepting = v; return this; },
};
const ctx = emu.ctx;
store.FORM_ID = "https://docs.google.com/forms/d/e/1FAIpQLSeGdBzcUkqlGzmpbOxq2Pk7OzXbAYAuW0ruXcrwQgBGYTB3Hg/viewform";
let threw = "";
try { ctx.connectForm(); } catch (e) { threw = e.message; }
check("public form link refused with a clear message", /EDIT link/.test(threw), threw);
store.FORM_ID = `https://docs.google.com/forms/d/${FORM_ID}/edit`;
store.PUBLIC_APP_URL = "https://badges.example.app/";
const formReport = ctx.connectForm();
check("connectForm installs one trigger and maps questions", triggers.length === 1 && triggers[0].fn === "onFormSubmitRegistration" && /Full name\s+<- الاسم الكامل/.test(formReport) && /Organization <- المؤسسة/.test(formReport), formReport.split("\n").slice(3, 7).join(" / "));
ctx.connectForm();
check("running connectForm again keeps a single trigger", triggers.length === 1);
const cfg2 = post({ action: "getConfig" });
check("config exposes form mode and link", cfg2.config.registrationMode === "form" && cfg2.config.formPublicUrl.includes("/viewform"));

const fakeResponse = (id, email, answers) => ({
  response: {
    getId: () => id,
    getRespondentEmail: () => email,
    getItemResponses: () => Object.entries(answers).map(([t, v]) => ({ getItem: () => ({ getTitle: () => t }), getResponse: () => v })),
  },
});
const rowsBefore = sheetRows().length;
ctx.onFormSubmitRegistration(fakeResponse("resp-001", "sara@example.com", { "الاسم الكامل": "سارة بن يوسف", "رقم الهاتف": "0661 22 33 44", "الولاية": "البليدة", "المؤسسة / الجامعة": "جامعة البليدة 2" }));
const fr = sheetRows().at(-1);
check("form submission -> participant row (source=form) with badge", sheetRows().length === rowsBefore + 1 && read(fr[1]) === "سارة بن يوسف" && read(fr[7]) === "Generated" && read(fr[15]) === "form" && read(fr[3]) === "0661223344");
const mail = sentMail.at(-1);
check("badge emailed with PDF attached and private link", mail && mail.to === "sara@example.com" && toBuf(mail.attachments[0].getBytes()).subarray(0, 5).toString() === "%PDF-" && mail.htmlBody.includes("https://badges.example.app/badge/" + read(fr[9])) && read(fr[16]) instanceof Date);
fs.writeFileSync(path.join(OUT, mail.attachments[0].getName()), toBuf(mail.attachments[0].getBytes()));
const mails1 = sentMail.length;
ctx.onFormSubmitRegistration(fakeResponse("resp-001", "sara@example.com", { "الاسم الكامل": "سارة بن يوسف" }));
check("trigger firing twice for one response: no new row, no second email", sheetRows().length === rowsBefore + 1 && sentMail.length === mails1);
ctx.onFormSubmitRegistration(fakeResponse("resp-002", "SARA@example.com", { "الاسم الكامل": "سارة بن يوسف" }));
check("same email again within 10 min: no new row, no email flood", sheetRows().length === rowsBefore + 1 && sentMail.length === mails1);
sheetRows().at(-1)[16] = new Date(Date.now() - 3600e3);
ctx.onFormSubmitRegistration(fakeResponse("resp-003", "sara@example.com", { "الاسم الكامل": "سارة بن يوسف" }));
check("same email later: existing badge re-sent, no new row", sheetRows().length === rowsBefore + 1 && sentMail.length === mails1 + 1 && /مسجّل مسبقًا/.test(sentMail.at(-1).htmlBody));

ctx.onFormSubmitRegistration(fakeResponse("resp-004", "x@example.com", { "الاسم الكامل": "12345" }));
const ferr = Object.values(spreadsheets)[0]._sheets["Form Errors"];
check("invalid form answer logged in 'Form Errors', no participant", ferr && ferr.rows.length === 2 && /VALIDATION/.test(read(ferr.rows[1][2])) && sheetRows().length === rowsBefore + 1);

const split = ctx.processFormResponse_({ "الاسم": "Yanis", "اللقب": "Belkacem", "Email": "yanis@example.com" }, "", "resp-005");
check("form with separate first name / last name questions", split.fullName === "Yanis Belkacem" && split.email === "yanis@example.com" && split.status === "Generated");

emu.setMailQuota(0);
ctx.onFormSubmitRegistration(fakeResponse("resp-006", "lina@example.com", { "الاسم الكامل": "Lina Saadi" }));
check("email quota exhausted: badge still made, reason recorded", read(sheetRows().at(-1)[7]) === "Generated" && /quota/.test(read(sheetRows().at(-1)[13])) && !read(sheetRows().at(-1)[16]));
emu.setMailQuota(100);
const found = post({ action: "findBadge", email: " LINA@example.com ", fullName: "lina saadi" });
check("badge lookup by email + name", found.ok && found.participant.fullName === "Lina Saadi" && /^[a-f0-9]{64}$/.test(found.participant.accessToken));
const notFound = post({ action: "findBadge", email: "lina@example.com", fullName: "Someone Else" });
check("lookup with wrong name refused", !notFound.ok && notFound.code === "NOT_FOUND");
for (let i = 0; i < 5; i++) post({ action: "findBadge", email: "probe@example.com", fullName: "x y z" });
const limited = post({ action: "findBadge", email: "probe@example.com", fullName: "x y z" });
check("lookup rate-limited per email", !limited.ok && limited.code === "TOO_MANY_RETRIES");

store.RENDER_URL = "http://127.0.0.1:1/api/render-badge";
const mails2 = sentMail.length;
ctx.onFormSubmitRegistration(fakeResponse("resp-007", "omar@example.com", { "الاسم الكامل": "Omar Ziani" }));
const om = sheetRows().at(-1);
check("renderer down on form submit: kept as Failed, no email", read(om[7]) === "Failed" && sentMail.length === mails2);
store.RENDER_URL = `http://127.0.0.1:${PORT}/api/render-badge`;

const regenOmar = post({ action: "adminRegenerate", token: T, participantId: read(om[0]) });
check("admin regenerates it and the participant is emailed then", regenOmar.ok && regenOmar.badgeStatus === "Generated" && sentMail.at(-1).to === "omar@example.com");
const closeForm = post({ action: "adminSaveSettings", token: T, settings: { registrationOpen: false } });
check("closing registration stops the form accepting responses", closeForm.ok && accepting === false);
post({ action: "adminSaveSettings", token: T, settings: { registrationOpen: true } });
check("re-opening registration re-opens the form", accepting === true);
const sys = post({ action: "adminGetSettings", token: T });
check("admin sees form status and email quota", sys.ok && sys.system.formConnected && sys.system.emailQuota >= 0);

// ---------------------------------------------------------------- committee report
const FORM = JSON.parse(fs.readFileSync(path.join(ROOT, "shared/report-form.json"), "utf8"));
const QS = FORM.sections.flatMap((s) => s.questions);
const goodReport = () => Object.fromEntries(QS.map((q) => [q.id,
  q.type === "select" || q.type === "radio" ? q.options[1] : q.type === "number" ? (q.id === "membersActive" ? "٧" : "12") :
  q.type === "date" ? "2023-09-15" : q.type === "textarea" ? "- نشاط أول\n- نشاط ثانٍ\n\n\n\nخلاصة" : "محمد أمين"]));
post({ action: "adminSaveSettings", token: T, settings: { reportEnabled: true } });
check("config exposes reportEnabled", post({ action: "getConfig" }).config.reportEnabled === true);
const noRep = R("Rania Saadi", "0661000201", { requestId: "req-report-000000000001" });
check("new page: no report needed", noRep.ok && noRep.participant.badgeStatus === "Generated");
const both = post({ action: "register", requestId: "req-report-000000000002", fullName: "K1", email: "bad", report: {} });
check("participant and report errors returned together", !both.ok && both.details.fields.fullName && both.details.fields.email && both.details.fields["report.wilaya"]);
const badVals = post({ action: "register", requestId: "req-report-000000000003", fullName: "Karim Saadi", email: "karim@example.com",
  report: { ...goodReport(), wilaya: "99 - Atlantis", meetingsRegularity: "أحيانًا", membersTotal: "abc", foundedOn: "2999-01-01" } });
check("report values checked (option lists, numbers, dates)", !badVals.ok && ["wilaya", "meetingsRegularity", "membersTotal", "foundedOn"].every((k) => badVals.details.fields["report." + k]));
const tooMany = post({ action: "register", requestId: "req-report-000000000004", fullName: "Karim Saadi", email: "karim@example.com",
  report: { ...goodReport(), membersTotal: "5", membersActive: "9" } });
check("active members cannot exceed total", !tooMany.ok && !!tooMany.details.fields["report.membersActive"]);
const okRep = post({ action: "register", requestId: "req-report-000000000005", fullName: "Karim Saadi", email: "karim@example.com",
  report: { ...goodReport(), structure: "=HYPERLINK(\"http://x\")", extra: "ignored" } });
check("registration with report -> badge generated", okRep.ok && okRep.participant.badgeStatus === "Generated", JSON.stringify(okRep.error || ""));
const repRows = Object.values(spreadsheets)[0]._sheets.Reports.rows;
check("Reports sheet has header + one row", repRows.length === 2 && repRows[0][0] === "Participant ID" && repRows[0].length === 3 + QS.length);
const rr = repRows[1];
check("report row linked to participant", read(rr[0]) === okRep.participant.participantId && read(rr[1]) === "Karim Saadi");
const col = (id) => 3 + QS.findIndex((q) => q.id === id);
check("Arabic-Indic digits converted to numbers", read(rr[col("membersActive")]) === 7 && read(rr[col("membersTotal")]) === 12);
check("line breaks kept, blank runs collapsed", read(rr[col("needs")]) === "- نشاط أول\n- نشاط ثانٍ\n\nخلاصة");
check("formula-looking answer stored as text", typeof rr[col("structure")] === "object" && rr[col("structure")].literal.startsWith("=HYPERLINK"));
check("wilaya shown in Organization column", read(sheetRows().at(-1)[4]) === QS[0].options[1]);
const again = post({ action: "register", requestId: "req-report-000000000005", fullName: "Karim Saadi", email: "karim@example.com", report: goodReport() });
check("retried request: no second report row", again.ok && again.participant.participantId === okRep.participant.participantId && Object.values(spreadsheets)[0]._sheets.Reports.rows.length === 2);
const reps = post({ action: "adminReports", token: T, participantId: okRep.participant.participantId });
check("admin list includes role and wilaya", post({ action: "adminList", token: T }).participants.some((p) => p.role === "مسؤول لجنة الشباب" && p.organization === "66 - مسعد"));
check("admin reads the report", reps.ok && reps.reports.length === 1 && reps.reports[0].answers.wilaya === QS[0].options[1] && reps.form.sections.length === 7);
check("admin reports need a session", post({ action: "adminReports", token: "f".repeat(64) }).code === "UNAUTHORIZED");
const longRep = post({ action: "register", requestId: "req-report-000000000006", fullName: "Lina Haddad", email: "lina@example.com", report: { ...goodReport(), needs: "x".repeat(6000) } });
check("over-long answer refused", !longRep.ok && !!longRep.details.fields["report.needs"]);

// Phones saved as numbers by the earlier version lost their leading 0: setup() repairs them.
const prow = sheetRows()[1];
prow[3] = 561550676;                       // what Sheets kept of "0561550676"
sheetRows()[2][3] = "21234567";           // same, as text once the column is formatted as text (landline 021 23 45 67)
const rep2 = emu.ctx.setup();
check("setup restores lost leading zeros", sheetRows()[1][3].literal === "0561550676" && sheetRows()[2][3].literal === "021234567" && /repaired.*: 2/.test(rep2), rep2.split("\n").find((l) => l.includes("repaired")));
check("setup leaves good phones alone", sheetRows()[0][3].literal === "+213555123456" && sheetRows()[3][3].literal === "0661000004");
const rep3 = emu.ctx.setup();
check("repair is idempotent", /repaired.*: 0/.test(rep3) && sheetRows()[1][3].literal === "0561550676");

for (let i = 0; i < 10; i++) post({ action: "adminLogin", password: "x" });
const locked = post({ action: "adminLogin", password: "correct-horse-battery" });
check("login locked after repeated failures", !locked.ok && locked.code === "LOCKED");
const unknown = post({ action: "dropTables" });
check("unknown action rejected", !unknown.ok && unknown.code === "UNKNOWN_ACTION");
check("locks never nested", emu.maxLockDepth === 1 && !emu.lockHeld);

server.kill();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
