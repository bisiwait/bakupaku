import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "admin_session";
const SESSION_MESSAGE = "bakupaku-admin-session";

/** 出先向けの既定。ブラウザを閉じるか、この秒数で切れる。 */
export const ADMIN_SESSION_MAX_AGE = 60 * 60 * 4;
/** 自宅端末だけ「この端末を信頼する」にしたとき。 */
export const ADMIN_TRUSTED_MAX_AGE = 60 * 60 * 24 * 7;

function secret(): string {
  return process.env.ADMIN_SECRET_KEY ?? "";
}

function sign(payload: string): string | null {
  const key = secret();
  if (!key) return null;
  return createHmac("sha256", key).update(`${SESSION_MESSAGE}:${payload}`).digest("hex");
}

function equalText(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  if (actualBytes.length !== expectedBytes.length) return false;
  return timingSafeEqual(actualBytes, expectedBytes);
}

export function createAdminSession(
  issuedAt = Math.floor(Date.now() / 1000),
  maxAge = ADMIN_SESSION_MAX_AGE,
): string | null {
  if (!Number.isInteger(issuedAt) || !Number.isInteger(maxAge)) return null;
  if (maxAge <= 0 || maxAge > ADMIN_TRUSTED_MAX_AGE) return null;
  const payload = `${issuedAt}.${maxAge}`;
  const mac = sign(payload);
  if (!mac) return null;
  return `${payload}.${mac}`;
}

export function isAdminSession(value: string | undefined | null): boolean {
  if (!value || !secret()) return false;
  const parts = value.split(".");
  if (parts.length !== 3) return false;

  const issuedAt = Number(parts[0]);
  const maxAge = Number(parts[1]);
  const mac = parts[2];
  if (!Number.isInteger(issuedAt) || !Number.isInteger(maxAge) || !mac) return false;
  if (maxAge <= 0 || maxAge > ADMIN_TRUSTED_MAX_AGE) return false;

  const now = Math.floor(Date.now() / 1000);
  if (issuedAt > now + 60) return false;
  if (now >= issuedAt + maxAge) return false;

  const expected = sign(`${issuedAt}.${maxAge}`);
  if (!expected) return false;
  return equalText(mac, expected);
}

export function passwordMatchesAdmin(input: string): boolean {
  const key = secret();
  if (!key || !input) return false;
  return equalText(input, key);
}

export function adminCookieOptions(secure: boolean, persist: boolean, maxAge: number) {
  return {
    name: ADMIN_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    ...(persist ? { maxAge } : {}),
  };
}
