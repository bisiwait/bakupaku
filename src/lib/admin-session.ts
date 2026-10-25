import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_COOKIE = "admin_session";
const SESSION_MESSAGE = "bakupaku-admin-session";
export const ADMIN_MAX_AGE = 60 * 60 * 24 * 7;

function secret(): string {
  return process.env.ADMIN_SECRET_KEY ?? "";
}

export function adminSessionValue(): string | null {
  const key = secret();
  if (!key) return null;
  return createHmac("sha256", key).update(SESSION_MESSAGE).digest("hex");
}

export function isAdminSession(value: string | undefined | null): boolean {
  const expected = adminSessionValue();
  if (!expected || !value) return false;
  const actualBytes = Buffer.from(value);
  const expectedBytes = Buffer.from(expected);
  if (actualBytes.length !== expectedBytes.length) return false;
  return timingSafeEqual(actualBytes, expectedBytes);
}

export function passwordMatchesAdmin(input: string): boolean {
  const key = secret();
  if (!key || !input) return false;
  const actualBytes = Buffer.from(input);
  const expectedBytes = Buffer.from(key);
  if (actualBytes.length !== expectedBytes.length) return false;
  return timingSafeEqual(actualBytes, expectedBytes);
}

export function adminCookieOptions(secure: boolean) {
  return {
    name: ADMIN_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: ADMIN_MAX_AGE,
  };
}
