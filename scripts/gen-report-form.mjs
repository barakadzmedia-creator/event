// Writes google-apps-script/ReportForm.gs from shared/report-form.json (the one source of the questions,
// also imported by the website). Run after editing the JSON: node scripts/gen-report-form.mjs
import fs from "node:fs";
const form = JSON.parse(fs.readFileSync(new URL("../shared/report-form.json", import.meta.url), "utf8"));
const wilayas = JSON.parse(fs.readFileSync(new URL("../shared/wilayas.json", import.meta.url), "utf8"));
const out =
  "/** GENERATED from shared/report-form.json and shared/wilayas.json by scripts/gen-report-form.mjs. Do not edit by hand. */\n" +
  "var WILAYAS = " + JSON.stringify(wilayas) + ";\n" +
  "var REPORT_FORM = " + JSON.stringify(form, null, 1) + ";\n";
fs.writeFileSync(new URL("../google-apps-script/ReportForm.gs", import.meta.url), out);
console.log("google-apps-script/ReportForm.gs written");
