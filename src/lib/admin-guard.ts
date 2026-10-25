import { cookies } from "next/headers";
import { isAdminSession } from "@/lib/admin-session";

/** 管理者ログイン済みなら null、未ログインなら 401 の Response を返す。 */
export async function adminDenied(): Promise<Response | null> {
  if (isAdminSession((await cookies()).get("admin_session")?.value)) return null;
  return Response.json(
    { error: "管理者のログインが必要です。" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}
