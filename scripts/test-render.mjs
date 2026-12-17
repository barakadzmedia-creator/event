// Renders test badges through the real API handler (same code Vercel runs) and checks the results.
// Usage: RENDER_SECRET=<32+ chars> node scripts/test-render.mjs [outDir]
import { mkdir, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import handler from "../api/render-badge.js";

const outDir = process.argv[2] || "test-output";
await mkdir(outDir, { recursive: true });
if (!process.env.RENDER_SECRET) process.env.RENDER_SECRET = "local-test-secret-local-test-secret-0001";

function call(body, secret = process.env.RENDER_SECRET, method = "POST") {
  const req = Readable.from([Buffer.from(JSON.stringify(body))]);
  Object.assign(req, { method, headers: { "x-render-secret": secret } });
  return new Promise((resolve) => {
    const headers = {};
    const res = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      end(data) { resolve({ status: this.statusCode, headers, data: Buffer.from(data ?? "") }); },
    };
    handler(req, res);
  });
}

const cases = [
  ["Tahar Touhami", 200],
  ["طاهر تهامي", 200],
  ["Abdelkader Ben Mohamed El Amine Boumediene", 200],
  ["عبد الرحمن بن محمد الأمين بوعلام", 200],
  ["Li", 200],
  ["Hélène Şahin-Özdemir", 200],
  ["   ", 422],
];
let failed = 0;
for (const [i, [name, expect]] of cases.entries()) {
  const r = await call({ name, participantId: `TEST-${i}` });
  const ok = r.status === expect && (expect !== 200 || (r.headers["content-type"] === "application/pdf" && r.data.subarray(0, 5).toString() === "%PDF-"));
  if (!ok) failed++;
  if (r.status === 200) await writeFile(`${outDir}/test-${i}.pdf`, r.data);
  console.log(ok ? "PASS" : "FAIL", JSON.stringify(name), r.status, r.headers["x-badge-font-size"] ?? r.data.toString().slice(0, 80));
}
const bad = await call({ name: "x" }, "wrong-secret");
console.log(bad.status === 401 ? "PASS" : "FAIL", "wrong secret ->", bad.status);
if (bad.status !== 401) failed++;
process.exit(failed ? 1 : 0);
