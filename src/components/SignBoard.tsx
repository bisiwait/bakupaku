"use client";

import { ZoomIn } from "lucide-react";
import { useState } from "react";

export function SignBoard({
  kicker = "コインパーキング",
  priceLabel,
  footnote,
  enlargeable = false,
  defaultEnlarged = false,
}: {
  kicker?: string;
  priceLabel: string;
  footnote: string;
  enlargeable?: boolean;
  defaultEnlarged?: boolean;
}) {
  const [enlarged, setEnlarged] = useState(defaultEnlarged);

  return (
    <figure className="relative border-[6px] border-[#d9d3c4] bg-paper text-ink shadow-[0_24px_60px_rgba(0,0,0,0.35)]">
      <figcaption className="sr-only">看板の大きい表示と、注記の転記</figcaption>
      <div className="border-b border-[#ddd6c6] px-5 py-3 text-center text-[11px] tracking-[0.35em]">
        {kicker}
      </div>
      <div className="px-5 py-6 text-center">
        <p className="text-sm font-bold tracking-widest">最大料金</p>
        <p className="mt-1 font-display text-5xl leading-none sm:text-6xl">{priceLabel}</p>
      </div>
      <div className="mx-5 mb-5 border border-dashed border-blast/70 bg-[#fff8f6] p-3">
        <p className="mb-1 text-[10px] font-bold tracking-widest text-blast">注記</p>
        <p className={`break-words leading-relaxed text-blast ${enlarged ? "text-sm" : "text-[10px]"}`}>{footnote}</p>
      </div>
      {enlargeable ? (
        <button
          type="button"
          onClick={() => setEnlarged((current) => !current)}
          className="absolute -bottom-4 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-hazard px-3 py-2 text-xs font-bold text-ink"
        >
          <ZoomIn size={14} aria-hidden="true" />
          {enlarged ? "米粒に戻す" : "米粒を拡大"}
        </button>
      ) : null}
    </figure>
  );
}
