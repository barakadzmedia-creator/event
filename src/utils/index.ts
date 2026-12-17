import type { ParticipantBadge } from "../types";

export function newRequestId(): string {
  const c = globalThis.crypto as Crypto;
  if (typeof c.randomUUID === "function") return c.randomUUID();
  // randomUUID needs a secure context; fall back to getRandomValues.
  return Array.from(c.getRandomValues(new Uint8Array(16)), (b: number) => b.toString(16).padStart(2, "0")).join("");
}

/** Saves a file from a Blob. Works on Android/iOS browsers and desktop. */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function openBlob(blob: Blob) {
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function formatDateTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("ar-DZ-u-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Algiers" }).format(d);
}

/** yyyy-mm-dd in Algiers time, for date filters. */
export function dayKey(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers" }).format(d);
}

export function hasArabic(s: string) {
  return /[\u0600-\u06FF]/.test(s);
}

// Badges registered on this device, so a participant who refreshes or comes back can reopen theirs.
const SAVED = "my_badges";
export const savedBadges = {
  list(): ParticipantBadge[] {
    try { return JSON.parse(localStorage.getItem(SAVED) ?? "[]"); } catch { return []; }
  },
  add(b: ParticipantBadge) {
    try {
      const rest = savedBadges.list().filter((x) => x.participantId !== b.participantId);
      localStorage.setItem(SAVED, JSON.stringify([b, ...rest].slice(0, 5)));
    } catch { /* storage unavailable */ }
  },
};

export const badgePath = (accessToken: string) => `/badge/${accessToken}`;
export const verifyUrl = (verifyToken: string) => `${window.location.origin}/verify/${verifyToken}`;
