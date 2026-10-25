import { Suspense } from "react";
import { connection } from "next/server";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { isAdminSession } from "@/lib/admin-session";

export const metadata = {
  title: "管理ダッシュボード",
  robots: { index: false, follow: false },
};

async function AdminGate({ children }: { children: React.ReactNode }) {
  await connection();
  const path = (await headers()).get("x-pathname") ?? "";
  const session = (await cookies()).get("admin_session")?.value;
  const signedIn = isAdminSession(session);

  if (path === "/admin/login" || path.startsWith("/admin/login/")) {
    if (signedIn) redirect("/admin");
    return children;
  }

  if (!signedIn) redirect("/admin/login");
  return children;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<p className="px-4 py-8 text-sm text-muted">確認しています…</p>}>
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}
