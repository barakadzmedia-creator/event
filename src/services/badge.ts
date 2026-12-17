import { callApi } from "./api";
import type { ParticipantBadge } from "../types";

export async function getBadgeInfo(accessToken: string): Promise<ParticipantBadge> {
  const r = await callApi<{ participant: ParticipantBadge }>("getBadge", { accessToken }, { retries: 2, timeoutMs: 20_000 });
  return r.participant;
}

export async function getBadgePdf(accessToken: string): Promise<Blob> {
  const r = await callApi<{ pdfBase64: string }>("getBadge", { accessToken, includePdf: true }, { retries: 2, timeoutMs: 60_000 });
  return base64ToPdf(r.pdfBase64);
}

export async function retryBadge(accessToken: string): Promise<ParticipantBadge> {
  const r = await callApi<{ participant: ParticipantBadge }>("retryBadge", { accessToken }, { timeoutMs: 100_000 });
  return r.participant;
}

export function base64ToPdf(b64: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: "application/pdf" });
}
