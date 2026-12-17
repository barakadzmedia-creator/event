// Local backend for trying the UI without a Google account: runs the real .gs code on the in-memory
// emulator plus the real renderer. Data lives in memory only and is lost when the process stops.
// Usage: node scripts/local-backend.mjs   (backend on http://127.0.0.1:8790, admin password "local-admin-pass")
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createEmulator } from "./gas-emulator.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SECRET = "local-backend-secret-local-backend-0001";
const RENDER_PORT = 8798;
const PORT = Number(process.env.PORT || 8790);

const renderer = spawn(process.execPath, [path.join(ROOT, "scripts/render-server.mjs")], {
  env: { ...process.env, RENDER_SECRET: SECRET, PORT: String(RENDER_PORT) }, stdio: ["ignore", "pipe", "inherit"],
});
await new Promise((ok) => renderer.stdout.once("data", ok));
process.on("exit", () => renderer.kill());
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));

const emu = createEmulator();
Object.assign(emu.store, { RENDER_URL: `http://127.0.0.1:${RENDER_PORT}/api/render-badge`, RENDER_SECRET: SECRET, ADMIN_PASSWORD: "local-admin-pass" });
emu.ctx.setup();

// LOCAL_FORM=1: simulate a connected Google Form. POST /__form-submit {email, answers} fires the trigger;
// GET /__last-mail returns the last email "sent" (to follow the link in it).
if (process.env.LOCAL_FORM) {
  const id = "1LocalFormEditId_abcdefghijklmnopqrstuv";
  emu.forms[id] = {
    getTitle: () => "تسجيل المشاركين", getItems: () => ["الاسم الكامل", "رقم الهاتف", "المؤسسة / الجامعة"].map((t) => ({ getTitle: () => t })),
    collectsEmail: () => true, getPublishedUrl: () => "https://docs.google.com/forms/d/e/LOCAL-DEMO/viewform",
    isAcceptingResponses: () => true, setAcceptingResponses() { return this; },
  };
  Object.assign(emu.store, { FORM_ID: `https://docs.google.com/forms/d/${id}/edit`, PUBLIC_APP_URL: process.env.PUBLIC_APP_URL || "http://localhost:4173" });
  console.log(emu.ctx.connectForm());
}
let responseSeq = 0;

http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") { res.setHeader("Access-Control-Allow-Headers", "content-type"); return res.end(); }
  if (req.url === "/__last-mail") {
    const m = emu.sentMail.at(-1);
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify(m ? { to: m.to, subject: m.subject, html: m.htmlBody, attachment: m.attachments?.[0]?.getName() } : null));
  }
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    if (req.url === "/__form-submit") {
      const { email, answers } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const r = { getId: () => `local-${++responseSeq}`, getRespondentEmail: () => email,
        getItemResponses: () => Object.entries(answers).map(([t, v]) => ({ getItem: () => ({ getTitle: () => t }), getResponse: () => v })) };
      emu.ctx.onFormSubmitRegistration({ response: r });
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify({ ok: true }));
    }
    const out = emu.ctx.doPost({ postData: { contents: Buffer.concat(chunks).toString("utf8") || "{}" } });
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(out.content);
  });
}).listen(PORT, "127.0.0.1", () => console.log(`local backend on http://127.0.0.1:${PORT}`));
