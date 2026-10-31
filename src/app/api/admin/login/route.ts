import { connection } from "next/server";
import { NextResponse } from "next/server";
import {
  ADMIN_SESSION_MAX_AGE,
  ADMIN_TRUSTED_MAX_AGE,
  adminCookieOptions,
  createAdminSession,
  passwordMatchesAdmin,
} from "@/lib/admin-session";

export async function POST(request: Request) {
  await connection();
  if (!process.env.ADMIN_SECRET_KEY) {
    return NextResponse.json(
      { error: "管理者パスワードが未設定です。ADMIN_SECRET_KEY を設定してください。" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "パスワードを確認してください。" }, { status: 400 });
  }
  const password = typeof body === "object" && body !== null && "password" in body ? String(body.password) : "";
  const persist = typeof body === "object" && body !== null && "persist" in body && body.persist === true;
  if (!passwordMatchesAdmin(password)) {
    return NextResponse.json({ error: "パスワードが違います。" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const maxAge = persist ? ADMIN_TRUSTED_MAX_AGE : ADMIN_SESSION_MAX_AGE;
  const token = createAdminSession(Math.floor(Date.now() / 1000), maxAge);
  if (!token) {
    return NextResponse.json({ error: "管理者パスワードが未設定です。" }, { status: 503 });
  }

  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  const secure = process.env.NODE_ENV === "production";
  response.cookies.set({ ...adminCookieOptions(secure, persist, maxAge), value: token });
  return response;
}
