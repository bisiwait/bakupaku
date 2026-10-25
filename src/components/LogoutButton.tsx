"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** フッターに置く、管理者のログアウト。 */
export function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function logout() {
    if (busy) return;
    setBusy(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      // 失敗しても、ログイン画面に戻して状態を読み直す。
      router.replace("/admin/login");
      router.refresh();
      setBusy(false);
    }
  }

  return (
    <button type="button" onClick={() => void logout()} disabled={busy} className="hover:text-hazard disabled:opacity-60">
      {busy ? "ログアウト中…" : "ログアウト"}
    </button>
  );
}
