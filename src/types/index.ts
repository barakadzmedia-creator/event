export type FieldMode = "hidden" | "optional" | "required";
export type OptionalField = "email" | "phone" | "organization";
export type BadgeStatus = "Pending" | "Generated" | "Failed";

export interface PublicConfig {
  eventName: string;
  eventNameEn: string;
  welcomeMessage: string;
  eventLogoUrl: string;
  registrationOpen: boolean;
  fields: Record<OptionalField, FieldMode>;
  registrationMode: "web" | "form";
  formPublicUrl: string;
  reportEnabled: boolean;
}

export type ReportQuestionType = "select" | "radio" | "text" | "textarea" | "number" | "date";
export interface ReportQuestion { id: string; label: string; type: ReportQuestionType; options?: string[] }
export interface ReportSection { id: string; title: string; description: string; questions: ReportQuestion[] }
export interface ReportForm { title: string; instructions: string[]; sections: ReportSection[] }
export type ReportAnswers = Record<string, string>;
export interface StoredReport { participantId: string; fullName: string; submittedAt: string; answers: ReportAnswers }

export interface RegistrationInput {
  fullName: string;
  role: string;
  wilaya: string;
  phone: string;
}

export interface ParticipantBadge {
  participantId: string;
  fullName: string;
  badgeStatus: BadgeStatus;
  fileName: string;
  accessToken: string;
  verifyToken: string;
  registeredAt: string;
}

export interface Verification {
  participantName: string;
  participantId: string;
  eventName: string;
  eventNameEn: string;
  registrationStatus: string;
  badgeStatus: BadgeStatus;
  registeredAt: string;
}

export interface AdminParticipant {
  participantId: string;
  fullName: string;
  email: string;
  phone: string;
  organization: string;
  role: string;
  registeredAt: string;
  badgeUrl: string;
  badgeStatus: BadgeStatus;
  fileName: string;
  lastError: string;
  verifyToken: string;
}

export interface AdminStats {
  total: number;
  today: number;
  generated: number;
  failed: number;
  pending: number;
}

export interface Settings {
  eventName: string;
  eventNameEn: string;
  welcomeMessage: string;
  eventLogoUrl: string;
  registrationOpen: boolean;
  duplicatePrevention: boolean;
  duplicateKeys: Array<"email" | "phone" | "name">;
  fields: Record<OptionalField, FieldMode>;
  idPrefix: string;
  templateFileId: string;
  registrationMode: "web" | "form";
  formPublicUrl: string;
  emailBadge: boolean;
  reportEnabled: boolean;
  formQuestions: Record<"fullName" | "firstName" | "lastName" | "email" | "phone" | "organization", string>;
}

export interface SystemInfo {
  renderConfigured: boolean;
  driveFolderUrl: string;
  spreadsheetUrl: string;
  customTemplate: boolean;
  formConnected: boolean;
  formPublicUrl: string;
  emailQuota: number;
  publicAppUrlSet: boolean;
}
