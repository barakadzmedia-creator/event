// Thin client for the Google Apps Script Web App.
// Requests are POST with a text/plain body, which Apps Script accepts without a CORS preflight.

const GAS_URL = (import.meta.env.VITE_GAS_URL as string | undefined)?.trim() ?? "";

export const apiConfigured = /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(GAS_URL);

export class ApiError extends Error {
  code: string;
  details: Record<string, unknown> | null;
  constructor(code: string, message: string, details: Record<string, unknown> | null = null) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

const NETWORK_MESSAGE = "تعذّر الاتصال بالخادم. تحقّق من اتصالك بالإنترنت ثم أعد المحاولة.";

interface CallOptions {
  timeoutMs?: number;
  /** Extra attempts after a network failure. Only for idempotent calls. */
  retries?: number;
}

export async function callApi<T>(action: string, params: Record<string, unknown> = {}, opts: CallOptions = {}): Promise<T> {
  if (!apiConfigured) {
    throw new ApiError("NOT_CONFIGURED", "التطبيق غير مُهيّأ: متغيّر VITE_GAS_URL مفقود أو غير صحيح.");
  }
  const { timeoutMs = 60_000, retries = 0 } = opts;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1500 * attempt));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(GAS_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action, ...params }),
        redirect: "follow",
        signal: ctrl.signal,
      });
    } catch (e) {
      lastErr = e;
      clearTimeout(timer);
      continue; // network drop or timeout: retry if allowed
    }
    clearTimeout(timer);
    let data: { ok: boolean; code?: string; error?: string; details?: Record<string, unknown> | null } & Record<string, unknown>;
    try {
      data = await res.json();
    } catch {
      throw new ApiError("BAD_RESPONSE", "استجابة غير متوقعة من الخادم. حاول مرة أخرى.");
    }
    if (!data.ok) throw new ApiError(data.code ?? "ERROR", data.error ?? "حدث خطأ.", data.details ?? null);
    return data as T;
  }
  const aborted = lastErr instanceof DOMException && lastErr.name === "AbortError";
  throw new ApiError(aborted ? "TIMEOUT" : "NETWORK", aborted ? "استغرق الخادم وقتًا طويلًا. أعد المحاولة." : NETWORK_MESSAGE);
}
