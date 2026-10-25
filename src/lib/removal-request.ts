import { sanitizePublicText } from "@/lib/public-text";

export const APPLICANT_ROLES = [
  { value: "operator", label: "駐車場運営事業者" },
  { value: "owner", label: "土地所有者" },
  { value: "user", label: "一般利用者" },
  { value: "other", label: "その他" },
] as const;

export const REMOVAL_REASONS = [
  { value: "revised", label: "料金改定・看板変更済み" },
  { value: "closed", label: "閉鎖済み" },
  { value: "inaccurate", label: "事実誤認" },
  { value: "other", label: "その他" },
] as const;

export type ApplicantRole = (typeof APPLICANT_ROLES)[number]["value"];
export type RemovalReason = (typeof REMOVAL_REASONS)[number]["value"];

export type RemovalRequestInput = {
  applicantRole: ApplicantRole;
  parkingName: string;
  parkingUrl: string | null;
  email: string;
  reason: RemovalReason;
  detail: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PARKING_PATH = /^\/(?:p|parking)\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRole(value: unknown): ApplicantRole | null {
  return APPLICANT_ROLES.some((item) => item.value === value) ? (value as ApplicantRole) : null;
}

function readReason(value: unknown): RemovalReason | null {
  return REMOVAL_REASONS.some((item) => item.value === value) ? (value as RemovalReason) : null;
}

function readParkingUrl(value: unknown): string | null | "invalid" {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return "invalid";
  const trimmed = value.trim();
  if (trimmed.length > 500) return "invalid";
  if (PARKING_PATH.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "invalid";
    if (PARKING_PATH.test(url.pathname)) return url.toString();
  } catch {
    return "invalid";
  }
  return "invalid";
}

export function parseRemovalRequest(value: unknown): { ok: true; value: RemovalRequestInput } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: "送信内容を読み取れませんでした。" };

  const applicantRole = readRole(value.applicantRole);
  if (!applicantRole) return { ok: false, error: "申請者種別を選択してください。" };

  const parkingName = typeof value.parkingName === "string" ? sanitizePublicText(value.parkingName).slice(0, 120) : "";
  if (parkingName.length < 1) return { ok: false, error: "対象パーキング名を入力してください。" };

  const parkingUrl = readParkingUrl(value.parkingUrl);
  if (parkingUrl === "invalid") return { ok: false, error: "対象URLは /p/ または /parking/ のページにしてください。" };

  const email = typeof value.email === "string" ? value.email.trim().slice(0, 200) : "";
  if (!EMAIL_PATTERN.test(email)) return { ok: false, error: "連絡先メールアドレスの形式を確認してください。" };

  const reason = readReason(value.reason);
  if (!reason) return { ok: false, error: "申請理由を選択してください。" };

  const detail = typeof value.detail === "string" ? sanitizePublicText(value.detail).slice(0, 2000) : "";
  if (detail.length < 10) return { ok: false, error: "根拠・修正内容は10文字以上で記入してください。" };

  return { ok: true, value: { applicantRole, parkingName, parkingUrl, email, reason, detail } };
}

export function isHoneypot(value: unknown): boolean {
  return isRecord(value) && typeof value.website === "string" && value.website.trim().length > 0;
}
