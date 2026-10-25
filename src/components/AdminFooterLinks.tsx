import { cookies } from "next/headers";
import Link from "next/link";
import { LogoutButton } from "@/components/LogoutButton";
import { isAdminSession } from "@/lib/admin-session";

/**
 * 管理者としてログインしているときだけ、フッターに「管理」と「ログアウト」を出す。
 * Cookie を読むので、<Suspense> の中で使う（ページ本体の静的な部分には影響しない）。
 */
export async function AdminFooterLinks() {
  const signedIn = isAdminSession((await cookies()).get("admin_session")?.value);
  if (!signedIn) return null;
  return (
    <>
      <Link href="/admin" className="hover:text-hazard">
        管理
      </Link>
      <LogoutButton />
    </>
  );
}
