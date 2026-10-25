import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isAdminSession } from "@/lib/admin-session";
import { isBasicAuthorized } from "@/lib/basic-auth";

function continueWithPath(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set("x-pathname", request.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

function adminGate(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const adminPage = path === "/admin" || path.startsWith("/admin/");
  const adminApi = path === "/api/admin" || path.startsWith("/api/admin/");
  if (!adminPage && !adminApi) return continueWithPath(request);
  if (path === "/admin/login" || path.startsWith("/admin/login/") || path === "/api/admin/login" || path === "/api/admin/logout") {
    return continueWithPath(request);
  }
  if (isAdminSession(request.cookies.get("admin_session")?.value)) return continueWithPath(request);

  if (adminApi) {
    return NextResponse.json(
      { error: "管理者のログインが必要です。" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const login = request.nextUrl.clone();
  login.pathname = "/admin/login";
  login.search = "";
  return NextResponse.redirect(login);
}

export function proxy(request: NextRequest) {
  if (process.env.ENABLE_BASIC_AUTH === "true" && !isBasicAuthorized(request.headers.get("authorization"))) {
    return new NextResponse("認証が必要です。", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Secure Staging"' },
    });
  }
  return adminGate(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|maplibre-gl-worker\\.mjs|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
