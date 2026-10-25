"use client";

import { useState } from "react";

export function AdminLoginForm() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(body.error ?? "ログインできませんでした。");
        return;
      }
      window.location.assign("/admin");
    } catch {
      setError("ログインできませんでした。");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="mx-auto mt-16 max-w-sm rounded-3xl border border-line bg-panel p-6"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">管理</p>
      <h1 className="mt-2 font-display text-3xl">ログイン</h1>
      <label className="mt-6 block text-sm">
        パスワード
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          className="mt-1 w-full rounded-xl border border-line bg-asphalt px-3 py-3"
        />
      </label>
      {error ? <p className="mt-3 text-sm text-blast">{error}</p> : null}
      <button
        type="submit"
        disabled={pending || password.length === 0}
        className="mt-5 w-full rounded-full bg-hazard px-4 py-3 font-bold text-ink disabled:opacity-50"
      >
        {pending ? "確認中…" : "ログイン"}
      </button>
    </form>
  );
}
