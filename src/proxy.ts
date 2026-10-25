import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isBasicAuthorized } from "@/lib/basic-auth";

export function proxy(request: NextRequest) {
  if (process.env.ENABLE_BASIC_AUTH !== "true") return NextResponse.next();
  if (isBasicAuthorized(request.headers.get("authorization"))) return NextResponse.next();

  return new NextResponse("認証が必要です。", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Secure Staging"' },
  });
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|maplibre-gl-worker\\.mjs|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
