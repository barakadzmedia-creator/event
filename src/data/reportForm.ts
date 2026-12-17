import raw from "../../shared/report-form.json";
import type { ReportForm } from "../types";

/** Same file the server validates against (google-apps-script/ReportForm.gs is generated from it). */
export const REPORT_FORM = raw as ReportForm;
