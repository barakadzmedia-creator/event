// POST /api/render-badge
// Called only by the Google Apps Script backend (server-to-server), authenticated with RENDER_SECRET.
// Body (JSON): { name: string, participantId?: string, templateBase64?: string }
// Success: 200 application/pdf (raw bytes). Failure: JSON { ok: false, code, error }.
import { timingSafeEqual } from "node:crypto";
import { renderBadge, BadgeError } from "../server/badge.mjs";

function secretMatches(given) {
  const expected = process.env.RENDER_SECRET || "";
  if (expected.length < 32 || typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function fail(res, status, code, error) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ ok: false, code, error }));
}

async function readJson(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    // Health check: tells you whether the secret is configured, never its value.
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ ok: true, service: "render-badge", secretConfigured: (process.env.RENDER_SECRET || "").length >= 32 }));
  }
  if (req.method !== "POST") return fail(res, 405, "METHOD_NOT_ALLOWED", "Use POST");
  if (!secretMatches(req.headers["x-render-secret"])) return fail(res, 401, "UNAUTHORIZED", "Invalid render secret");

  let body;
  try {
    body = await readJson(req);
  } catch {
    return fail(res, 400, "BAD_JSON", "Body must be JSON");
  }
  try {
    const templatePdf = body.templateBase64 ? Buffer.from(String(body.templateBase64), "base64") : undefined;
    const out = await renderBadge({ name: body.name, participantId: body.participantId, templatePdf });
    res.status(200);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("X-Badge-Font-Size", out.size.toFixed(2));
    res.setHeader("X-Badge-Lines", String(out.lines));
    return res.end(Buffer.from(out.bytes));
  } catch (e) {
    if (e instanceof BadgeError) return fail(res, 422, e.code, e.message);
    console.error("render-badge failed", e);
    return fail(res, 500, "RENDER_FAILED", "Badge rendering failed");
  }
}
