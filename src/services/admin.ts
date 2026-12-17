import { callApi } from "./api";
import { base64ToPdf } from "./badge";
import type { AdminParticipant, AdminStats, ReportForm, Settings, StoredReport, SystemInfo } from "../types";

const KEY = "admin_session";

export const session = {
  get: (): string => {
    try { return sessionStorage.getItem(KEY) ?? ""; } catch { return ""; }
  },
  set: (t: string) => {
    try { sessionStorage.setItem(KEY, t); } catch { /* private mode */ }
  },
  clear: () => {
    try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
  },
};

const withToken = (p: Record<string, unknown> = {}) => ({ token: session.get(), ...p });

export async function login(password: string): Promise<void> {
  const r = await callApi<{ token: string }>("adminLogin", { password });
  session.set(r.token);
}

export async function logout(): Promise<void> {
  try { await callApi("adminLogout", withToken()); } finally { session.clear(); }
}

export async function listParticipants() {
  return callApi<{ stats: AdminStats; participants: AdminParticipant[]; spreadsheetUrl: string }>("adminList", withToken(), { retries: 1 });
}

export async function downloadAdminBadge(participantId: string): Promise<{ blob: Blob; fileName: string }> {
  const r = await callApi<{ pdfBase64: string; fileName: string }>("adminGetBadge", withToken({ participantId }), { retries: 1 });
  return { blob: base64ToPdf(r.pdfBase64), fileName: r.fileName };
}

export async function regenerate(participantId: string) {
  return callApi<{ badgeStatus: string; lastError: string }>("adminRegenerate", withToken({ participantId }), { timeoutMs: 120_000 });
}

export async function regenerateFailed() {
  return callApi<{ attempted: number; succeeded: number; remaining: number }>("adminRegenerateFailed", withToken(), { timeoutMs: 330_000 });
}

export async function getSettings() {
  return callApi<{ settings: Settings; system: SystemInfo }>("adminGetSettings", withToken());
}

export async function saveSettings(settings: Partial<Settings>) {
  return callApi<{ settings: Settings; warning?: string }>("adminSaveSettings", withToken({ settings }));
}

export async function testRender(name: string): Promise<{ blob: Blob; fileName: string }> {
  const r = await callApi<{ pdfBase64: string; fileName: string }>("adminTestRender", withToken({ name }), { timeoutMs: 90_000 });
  return { blob: base64ToPdf(r.pdfBase64), fileName: r.fileName };
}

export async function uploadLogo(base64: string, mimeType: string) {
  return callApi<{ eventLogoUrl: string }>("adminUploadLogo", withToken({ base64, mimeType }), { timeoutMs: 60_000 });
}

export async function uploadTemplate(base64: string) {
  return callApi<{ templateFileId: string }>("adminUploadTemplate", withToken({ base64 }), { timeoutMs: 120_000 });
}

export async function resetTemplate() {
  return callApi("adminResetTemplate", withToken());
}

export async function changePassword(currentPassword: string, newPassword: string) {
  return callApi("adminChangePassword", withToken({ currentPassword, newPassword }));
}

/** Committee reports from the Reports sheet: all of them, or one participant's. */
export async function fetchReports(participantId?: string) {
  return callApi<{ form: ReportForm; reports: StoredReport[] }>("adminReports", withToken(participantId ? { participantId } : {}), { retries: 1, timeoutMs: 60_000 });
}
