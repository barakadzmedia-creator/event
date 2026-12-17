import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ClipboardList, Download, FileSpreadsheet, RefreshCw, Search } from "lucide-react";
import { Spinner } from "../common";
import { downloadAdminBadge, fetchReports, regenerate } from "../../services/admin";
import { dayKey, formatDateTime, hasArabic, saveBlob } from "../../utils";
import type { AdminParticipant, BadgeStatus, ReportForm, StoredReport } from "../../types";

const STATUS_LABEL: Record<BadgeStatus, string> = { Generated: "جاهز", Failed: "فشل", Pending: "قيد الإنشاء" };
const STATUS_STYLE: Record<BadgeStatus, string> = {
  Generated: "bg-[#e6f4e9] text-pine",
  Failed: "bg-[#fbe9e9] text-alert",
  Pending: "bg-gold-soft text-forest",
};

interface Props {
  participants: AdminParticipant[];
  onChanged: () => void;
  onError: (e: unknown) => void;
}

const EXPORT_HEADERS = ["Participant ID", "Full Name", "Role", "Wilaya", "Phone", "Email", "Registration Date", "Badge PDF URL", "Badge Status"];
const exportRow = (p: AdminParticipant) => [p.participantId, p.fullName, p.role, p.organization, p.phone, p.email, formatDateTime(p.registeredAt), p.badgeUrl, p.badgeStatus];

export function ParticipantsTable({ participants, onChanged, onError }: Props) {
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState<"" | BadgeStatus>("");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<Record<string, "dl" | "regen" | "report" | undefined>>({});
  const [reports, setReports] = useState<Record<string, { form: ReportForm; report: StoredReport | null }>>({});
  const [exporting, setExporting] = useState(false);

  async function loadReport(p: AdminParticipant) {
    setBusy((b) => ({ ...b, [p.participantId]: "report" }));
    try {
      const r = await fetchReports(p.participantId);
      setReports((x) => ({ ...x, [p.participantId]: { form: r.form, report: r.reports[r.reports.length - 1] ?? null } }));
    } catch (e) { onError(e); }
    finally { setBusy((b) => ({ ...b, [p.participantId]: undefined })); }
  }

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return participants.filter((p) => {
      if (needle && ![p.fullName, p.participantId, p.organization, p.role, p.phone].some((x) => (x || "").toLowerCase().includes(needle))) return false;
      const d = dayKey(p.registeredAt);
      if (from && d < from) return false;
      if (to && d > to) return false;
      if (status && p.badgeStatus !== status) return false;
      return true;
    });
  }, [participants, q, from, to, status]);

  async function download(p: AdminParticipant) {
    setBusy((b) => ({ ...b, [p.participantId]: "dl" }));
    try {
      const { blob, fileName } = await downloadAdminBadge(p.participantId);
      saveBlob(blob, fileName);
    } catch (e) { onError(e); }
    finally { setBusy((b) => ({ ...b, [p.participantId]: undefined })); }
  }

  async function regen(p: AdminParticipant) {
    setBusy((b) => ({ ...b, [p.participantId]: "regen" }));
    try { await regenerate(p.participantId); onChanged(); }
    catch (e) { onError(e); }
    finally { setBusy((b) => ({ ...b, [p.participantId]: undefined })); }
  }

  function exportCsv() {
    const esc = (v: string) => {
      const s = /^[=+\-@]/.test(v) ? `'${v}` : v; // keep spreadsheet apps from running it as a formula
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [EXPORT_HEADERS, ...rows.map(exportRow)].map((r) => r.map((v) => esc(String(v ?? ""))).join(",")).join("\r\n");
    saveBlob(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }), `participants_${new Date().toISOString().slice(0, 10)}.csv`);
  }

  async function exportXlsx() {
    setExporting(true);
    try { await buildXlsx(); } catch (e) { onError(e); } finally { setExporting(false); }
  }

  async function buildXlsx() {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([EXPORT_HEADERS, ...rows.map(exportRow)]);
    ws["!cols"] = [14, 30, 28, 16, 28, 20, 50, 12].map((wch) => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Participants");
    const { form, reports: all } = await fetchReports();
    if (all.length) {
      const shown = new Set(rows.map((p) => p.participantId));
      const qs = form.sections.flatMap((sec) => sec.questions);
      const data = all.filter((r) => shown.has(r.participantId)).map((r) => [r.participantId, r.fullName, formatDateTime(r.submittedAt), ...qs.map((q) => r.answers[q.id] ?? "")]);
      const rs = XLSX.utils.aoa_to_sheet([["Participant ID", "Full Name", "Submitted At", ...qs.map((q) => q.label)], ...data]);
      rs["!cols"] = [{ wch: 14 }, { wch: 26 }, { wch: 18 }, ...qs.map(() => ({ wch: 40 }))];
      XLSX.utils.book_append_sheet(wb, rs, "Reports");
    }
    const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
    saveBlob(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `participants_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="relative min-w-[14rem] flex-1">
          <span className="sr-only">بحث بالاسم أو رقم المشارك</span>
          <Search className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-ink-soft" />
          <input className="field py-2.5 pr-9" placeholder="بحث بالاسم أو الولاية أو الهاتف أو رقم المشارك" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-ink-soft">من تاريخ</span>
          <input type="date" className="field latin py-2" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-ink-soft">إلى تاريخ</span>
          <input type="date" className="field latin py-2" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-ink-soft">حالة البادج</span>
          <select className="field py-2" value={status} onChange={(e) => setStatus(e.target.value as "" | BadgeStatus)}>
            <option value="">الكل</option>
            <option value="Generated">جاهز</option>
            <option value="Failed">فشل</option>
            <option value="Pending">قيد الإنشاء</option>
          </select>
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">{rows.length} من {participants.length} مشارك</p>
        <div className="flex gap-2">
          <button className="btn-quiet btn-sm" onClick={exportCsv} disabled={!rows.length}><Download className="h-4 w-4" /> CSV</button>
          <button className="btn-quiet btn-sm" onClick={exportXlsx} disabled={!rows.length || exporting}>{exporting ? <Spinner className="h-4 w-4" /> : <FileSpreadsheet className="h-4 w-4" />} Excel</button>
        </div>
      </div>

      <div className="mt-3 overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full min-w-[900px] text-right text-sm">
          <thead className="bg-[#f5f9f5] text-ink-soft">
            <tr>
              <th className="px-4 py-3 font-medium">رقم المشارك</th>
              <th className="px-4 py-3 font-medium">الاسم الكامل</th>
              <th className="px-4 py-3 font-medium">الصفة</th>
              <th className="px-4 py-3 font-medium">الولاية</th>
              <th className="px-4 py-3 font-medium">تاريخ التسجيل</th>
              <th className="px-4 py-3 font-medium">البادج</th>
              <th className="px-4 py-3 font-medium"><span className="sr-only">إجراءات</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-10 text-center text-ink-soft">{participants.length ? "لا توجد نتائج لهذا البحث." : "لم يسجّل أحد بعد. شارك رمز QR الخاص بالتسجيل."}</td></tr>
            )}
            {rows.map((p) => (
              <Fragment key={p.participantId}>
                <tr className="border-t border-line align-middle">
                  <td className="latin px-4 py-3 font-medium" dir="ltr">{p.participantId}</td>
                  <td className={`px-4 py-3 font-bold ${hasArabic(p.fullName) ? "" : "latin"}`} dir="auto">{p.fullName}</td>
                  <td className="max-w-48 truncate px-4 py-3" dir="auto" title={p.role}>{p.role || "—"}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{p.organization || "—"}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-ink-soft">{formatDateTime(p.registeredAt)}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_STYLE[p.badgeStatus] ?? ""}`}>{STATUS_LABEL[p.badgeStatus] ?? p.badgeStatus}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      {p.badgeStatus === "Generated" && (
                        <button className="btn-quiet btn-sm" onClick={() => download(p)} disabled={!!busy[p.participantId]} title="تحميل البادج">
                          {busy[p.participantId] === "dl" ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                          <span className="hidden sm:inline">PDF</span>
                        </button>
                      )}
                      <button
                        className={`${p.badgeStatus === "Generated" ? "btn-quiet" : "btn-primary"} btn-sm`}
                        onClick={() => regen(p)}
                        disabled={!!busy[p.participantId]}
                        title="إعادة إنشاء البادج"
                      >
                        {busy[p.participantId] === "regen" ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />}
                        <span className="hidden sm:inline">{p.badgeStatus === "Generated" ? "إعادة" : "إنشاء"}</span>
                      </button>
                      <button
                        className="btn-quiet btn-sm"
                        onClick={() => setOpen(open === p.participantId ? null : p.participantId)}
                        aria-expanded={open === p.participantId}
                        title="التفاصيل"
                      >
                        <ChevronDown className={`h-4 w-4 transition-transform ${open === p.participantId ? "rotate-180" : ""}`} />
                      </button>
                    </div>
                  </td>
                </tr>
                {open === p.participantId && (
                  <tr className="bg-[#fafcfa]">
                    <td colSpan={7} className="px-4 py-4">
                      <dl className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
                        <div><dt className="text-xs text-ink-soft">الصفة</dt><dd dir="auto">{p.role || "—"}</dd></div>
                        <div><dt className="text-xs text-ink-soft">الهاتف</dt><dd className="latin" dir="ltr">{p.phone || "—"}</dd></div>
                        <div><dt className="text-xs text-ink-soft">الولاية</dt><dd dir="auto">{p.organization || "—"}</dd></div>
                        {p.email && <div><dt className="text-xs text-ink-soft">البريد الإلكتروني</dt><dd className="latin" dir="ltr">{p.email}</dd></div>}
                        <div><dt className="text-xs text-ink-soft">ملف البادج</dt><dd>{p.badgeUrl ? <a className="latin text-pine underline" href={p.badgeUrl} target="_blank" rel="noreferrer">{p.fileName}</a> : "—"}</dd></div>
                        {p.lastError && <div className="sm:col-span-2"><dt className="text-xs text-ink-soft">آخر خطأ</dt><dd className="latin text-alert" dir="ltr">{p.lastError}</dd></div>}
                      </dl>
                      <ReportView loaded={reports[p.participantId]} loading={busy[p.participantId] === "report"} onLoad={() => loadReport(p)} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReportView({ loaded, loading, onLoad }: { loaded?: { form: ReportForm; report: StoredReport | null }; loading: boolean; onLoad: () => void }) {
  if (!loaded) {
    return (
      <button className="btn-quiet btn-sm mt-4" onClick={onLoad} disabled={loading}>
        {loading ? <Spinner className="h-4 w-4" /> : <ClipboardList className="h-4 w-4" />} عرض تقرير اللجنة
      </button>
    );
  }
  if (!loaded.report) return <p className="mt-4 text-sm text-ink-soft">لا يوجد تقرير لهذا المشارك.</p>;
  const a = loaded.report.answers;
  return (
    <div className="mt-5 space-y-5 border-t border-line pt-4">
      {loaded.form.sections.map((sec) => (
        <section key={sec.id}>
          <h4 className="font-bold text-forest">{sec.title}</h4>
          <dl className="mt-2 space-y-3">
            {sec.questions.map((q) => (
              <div key={q.id}>
                <dt className="text-xs text-ink-soft">{q.label}</dt>
                <dd className="whitespace-pre-line leading-relaxed" dir="auto">{a[q.id] || "—"}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
