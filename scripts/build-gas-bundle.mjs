// Builds google-apps-script/dist/App.gs: all .gs files in one compact file (names kept, comments removed),
// installed into Apps Script by the loader (google-apps-script/Loader.gs.txt). Prints its SHA-256.
// Usage: node scripts/build-gas-bundle.mjs   (needs: npm i -D terser)
import fs from "node:fs";
import crypto from "node:crypto";
import { minify } from "terser";
import { execFileSync } from "node:child_process";
execFileSync(process.execPath, [new URL("./gen-report-form.mjs", import.meta.url).pathname], { stdio: "inherit" });

const dir = new URL("../google-apps-script/", import.meta.url);
const files = ["ReportForm.gs", "Code.gs", "Registration.gs", "BadgeGenerator.gs", "Verification.gs", "Admin.gs", "FormIntegration.gs"];
const src = files.map((f) => fs.readFileSync(new URL(f, dir), "utf8")).join("\n");
const r = await minify(src, { compress: false, mangle: false, format: { comments: false, ascii_only: false } });
fs.mkdirSync(new URL("dist/", dir), { recursive: true });
fs.writeFileSync(new URL("dist/App.gs", dir), r.code);
console.log("dist/App.gs", r.code.length, "chars, sha256", crypto.createHash("sha256").update(r.code).digest("hex"));
