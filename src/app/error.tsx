"use client";

import { useEffect } from "react";

export default function Error({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[50vh] max-w-xl flex-col items-start justify-center gap-4 px-4 py-20">
      <p className="font-display text-3xl">表示できませんでした</p>
      <p className="text-muted">時間をおいて、もう一度開いてください。</p>
      <button
        type="button"
        onClick={() => retry()}
        className="rounded-full bg-hazard px-5 py-3 font-bold text-ink"
      >
        再読み込み
      </button>
    </div>
  );
}
