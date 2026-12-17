import { callApi } from "./api";
import type { ParticipantBadge, PublicConfig, RegistrationInput, ReportAnswers, Verification } from "../types";

export async function fetchConfig(): Promise<PublicConfig> {
  const r = await callApi<{ config: PublicConfig }>("getConfig", {}, { retries: 2, timeoutMs: 20_000 });
  return r.config;
}

/**
 * Registers and waits for the badge PDF. The requestId makes retries after a network drop safe:
 * the server returns the same participant instead of creating a second one.
 */
export async function register(input: RegistrationInput, requestId: string, report?: ReportAnswers): Promise<ParticipantBadge> {
  const r = await callApi<{ participant: ParticipantBadge }>("register", { ...input, requestId, ...(report ? { report } : {}) }, { retries: 2, timeoutMs: 100_000 });
  return r.participant;
}

export async function verify(verifyToken: string): Promise<Verification> {
  const r = await callApi<{ verification: Verification }>("verify", { verifyToken }, { retries: 1, timeoutMs: 20_000 });
  return r.verification;
}

/** For people who registered through the Google Form: the email they used + their name. */
export async function findBadge(email: string, fullName: string): Promise<ParticipantBadge> {
  const r = await callApi<{ participant: ParticipantBadge }>("findBadge", { email, fullName }, { timeoutMs: 30_000 });
  return r.participant;
}
