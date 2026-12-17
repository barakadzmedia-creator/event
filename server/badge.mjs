// Badge renderer: the original badge PDF (artwork untouched) + the participant name drawn as vector outlines.
// Shaping by HarfBuzz (correct Arabic joining + RTL), drawing by pdf-lib.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, rgb } from "pdf-lib";
import * as hb from "harfbuzzjs";

// ---- Template geometry, measured on the 300 dpi artwork (1181 x 1594 px = 100 x 135 mm) ----
// Design v2 (17 Dec 2026): "مشارك" ink y=1136..1199 px, "PARTICIPANT" ink y=1307..1330 px,
// both centred on x≈593.5 px; corner brackets x=289/892 px, arms end at y=1202 and start at y=1286.
const PX = 283.44 / 1181; // pt per artwork pixel
export const TEMPLATE = {
  pageW: 283.44,
  pageH: 382.56,
  centerX: 593.5 * PX, // same axis as the two labels
  centerY: 1253 * PX, // midway between the labels (measured from the top)
  maxWidth: 500 * PX, // keeps >= 40px clear of the brackets on each side
  zoneTop: 1211 * PX, // 12px below the ink of "مشارك"
  zoneBottom: 1295 * PX, // 12px above the ink of "PARTICIPANT"
  lineGap: 1.22,
  color: rgb(0x25 / 255, 0x7c / 255, 0x41 / 255), // dark green sampled from the artwork (#257C41)
  latin: { file: "Roboto-Bold-Latin.ttf", maxSize: 16, minSize: 10.5 },
  arabic: { file: "NotoSansArabic-Bold-Arabic.ttf", maxSize: 14.5, minSize: 10.5 },
};

const PARTICLES = new Set(["بن", "ابن", "بنت", "عبد", "أبو", "ابو", "آيت", "ولد", "ben", "bin", "ibn", "el", "al", "abd", "abou", "abu", "ait", "ould", "de", "van", "von"]);
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Split the name into script runs (Arabic / other); spaces join the current run.
function runs(text) {
  const out = [];
  for (const ch of text) {
    const kind = ARABIC.test(ch) ? "arabic" : ch === " " ? null : "latin";
    const last = out[out.length - 1];
    if (!last) out.push({ kind: kind || "latin", text: ch });
    else if (kind === null || kind === last.kind) last.text += ch;
    else out.push({ kind, text: ch });
  }
  return out;
}

// Shape one run -> glyph list in visual order, in font units.
function shapeRun(f, text) {
  const buf = new hb.Buffer();
  buf.addText(text);
  buf.guessSegmentProperties();
  hb.shape(f.font, buf);
  const infos = buf.getGlyphInfos();
  const pos = buf.getGlyphPositions();
  const glyphs = infos.map((g, i) => ({ gid: g.codepoint, ...pos[i] }));
  if (glyphs.some((g) => g.gid === 0)) throw new Error(`Missing glyph for "${text}"`);
  return glyphs;
}

// Build one SVG path (y flipped so it maps to PDF y-up) for a line at the given size.
function layoutLine(fonts, text) {
  const rs = runs(text);
  const rtl = ARABIC.test(text.match(/[A-Za-z\u0600-\u06FF]/)?.[0] ?? "");
  const visual = rtl ? [...rs].reverse() : rs;
  return visual.map((r) => {
    const f = fonts[r.kind];
    const glyphs = shapeRun(f, r.kind === "latin" && rtl ? r.text.trim() : r.text);
    return { f, glyphs, kind: r.kind };
  });
}

function pathFor(pieces, sizeFor) {
  let pen = 0; // in points
  let d = "";
  let top = -Infinity, bottom = Infinity;
  for (const p of pieces) {
    const s = sizeFor(p.kind) / p.f.upem;
    for (const g of p.glyphs) {
      const raw = p.f.font.glyphToPath(g.gid);
      const gx = pen + g.xOffset * s;
      const gy = g.yOffset * s;
      d += raw.replace(/(-?\d*\.?\d+(?:e-?\d+)?),(-?\d*\.?\d+(?:e-?\d+)?)/g, (_, x, y) => {
        const X = gx + parseFloat(x) * s;
        const Y = gy + parseFloat(y) * s;
        top = Math.max(top, Y); bottom = Math.min(bottom, Y);
        return `${X.toFixed(3)},${(-Y).toFixed(3)}`;
      });
      pen += g.xAdvance * s;
    }
  }
  return { d, width: pen, top, bottom };
}

export function normalizeName(name) {
  return String(name ?? "").normalize("NFC").replace(/[\u0000-\u001F\u200B-\u200F\u202A-\u202E]/g, "").replace(/\s+/g, " ").trim();
}

// Choose size and position. One line if it fits at >= minSize, else two balanced lines.
// The text block must stay inside the clear zone between the two labels.
function fit(fonts, name) {
  const T = TEMPLATE;
  const isAr = ARABIC.test(name);
  const spec = isAr ? T.arabic : T.latin;
  const one = layoutLine(fonts, name);
  const w1 = pathFor(one, () => 1).width;
  const words = name.split(" ");
  let lineSets = [[one]];
  if (T.maxWidth / w1 < spec.minSize && words.length > 1) {
    let best = null;
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(" "), b = words.slice(i).join(" ");
      const la = layoutLine(fonts, a), lb = layoutLine(fonts, b);
      // Never end a line on a name particle (bin, El, Abd, ...): it belongs with the next word.
      const penalty = PARTICLES.has(words[i - 1].toLowerCase()) ? 1e6 : 0;
      const m = Math.max(pathFor(la, () => 1).width, pathFor(lb, () => 1).width) + penalty;
      if (!best || m < best.m) best = { la, lb, m };
    }
    lineSets = [[best.la, best.lb]];
  }
  const set = lineSets[0];
  const maxW = Math.max(...set.map((p) => pathFor(p, () => 1).width));
  let size = Math.min(set.length === 1 ? spec.maxSize : spec.minSize, T.maxWidth / maxW);
  const zoneTop = T.pageH - T.zoneTop, zoneBottom = T.pageH - T.zoneBottom; // PDF y-up
  const cy = T.pageH - T.centerY;
  for (let iter = 0; iter < 60; iter++, size *= 0.97) {
    const gap = size * T.lineGap;
    const lines = set.map((p) => pathFor(p, () => size));
    // Offsets relative to the first baseline.
    const inkTop = lines[0].top;
    const lastBase = -(lines.length - 1) * gap;
    const inkBottom = Math.min(...lines.map((l, i) => -i * gap + l.bottom));
    // Optical centre: from the last baseline to the top of the ink (descenders hang).
    let b0 = cy - (inkTop + lastBase) / 2;
    if (b0 + inkTop > zoneTop) b0 = zoneTop - inkTop;
    if (b0 + inkBottom < zoneBottom) b0 = zoneBottom - inkBottom;
    if (b0 + inkTop <= zoneTop + 0.01 && b0 + inkBottom >= zoneBottom - 0.01) {
      return { lines, size, baselines: lines.map((_, i) => b0 - i * gap) };
    }
  }
  throw new Error("Name cannot fit the badge slot");
}

// Assets are resolved from this folder (server/), with a cwd fallback for serverless bundles.
const HERE = path.dirname(fileURLToPath(import.meta.url));
async function readAsset(rel) {
  try {
    return await readFile(path.join(HERE, rel));
  } catch {
    return await readFile(path.join(process.cwd(), "server", rel));
  }
}

let cache = null;
async function assets() {
  if (!cache) {
    const [lat, ar, tpl] = await Promise.all([
      readAsset(`fonts/${TEMPLATE.latin.file}`),
      readAsset(`fonts/${TEMPLATE.arabic.file}`),
      readAsset("assets/badge_template.pdf"),
    ]);
    const mk = (data) => {
      const face = new hb.Face(new hb.Blob(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)));
      return { face, font: new hb.Font(face), upem: face.upem };
    };
    cache = { fonts: { latin: mk(lat), arabic: mk(ar) }, template: tpl };
  }
  return cache;
}

/**
 * Render one badge.
 * @param {{name: string, participantId?: string, templatePdf?: Uint8Array}} opts
 * @returns {Promise<{bytes: Uint8Array, size: number, lines: number, name: string}>}
 */
export async function renderBadge({ name, participantId, templatePdf }) {
  const clean = normalizeName(name);
  if (!clean) throw new BadgeError("EMPTY_NAME", "Name is empty");
  if (clean.length > 120) throw new BadgeError("NAME_TOO_LONG", "Name is too long");
  const { fonts, template } = await assets();
  let fitted;
  try {
    fitted = fit(fonts, clean);
  } catch (e) {
    throw new BadgeError(String(e.message).startsWith("Missing glyph") ? "UNSUPPORTED_CHARACTERS" : "LAYOUT_FAILED", e.message);
  }
  const { lines, size, baselines } = fitted;

  const doc = await PDFDocument.load(templatePdf ?? template);
  if (doc.getPageCount() !== 1) throw new BadgeError("BAD_TEMPLATE", "Template must have exactly one page");
  const page = doc.getPage(0);
  const T = TEMPLATE;
  const { width, height } = page.getSize();
  if (Math.abs(width - T.pageW) > 1 || Math.abs(height - T.pageH) > 1) {
    throw new BadgeError("BAD_TEMPLATE", `Template must be ${T.pageW}x${T.pageH} pt (100x135 mm)`);
  }
  lines.forEach((ln, i) => {
    page.drawSvgPath(ln.d, { x: T.centerX - ln.width / 2, y: baselines[i], color: T.color, borderWidth: 0 });
  });

  doc.setTitle(`Badge ${participantId ?? ""} ${clean}`.replace(/\s+/g, " ").trim());
  doc.setSubject("Participant badge");
  doc.setCreator("Event badge generator");
  doc.setProducer("Event badge generator");
  doc.setCreationDate(new Date());
  doc.setModificationDate(new Date());
  return { bytes: await doc.save(), size, lines: lines.length, name: clean };
}

export class BadgeError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
