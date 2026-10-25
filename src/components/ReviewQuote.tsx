import { sanitizePublicText } from "@/lib/public-text";

const SOURCE_NOTE = "※Google マップ上の一般ユーザーによる投稿情報（事実確認を推奨）";

export function ReviewQuote({ text, compact = false }: { text: string; compact?: boolean }) {
  const cleaned = sanitizePublicText(text);
  if (!cleaned) return null;

  if (compact) {
    return (
      <span className="mt-2 block">
        <span className="block truncate text-xs text-paper/80">{cleaned}</span>
        <span className="mt-1 block text-[11px] leading-relaxed text-muted">{SOURCE_NOTE}</span>
      </span>
    );
  }

  return (
    <figure className="mt-3">
      <blockquote className="border-l-2 border-hazard pl-3 text-sm leading-relaxed">{cleaned}</blockquote>
      <figcaption className="mt-1 text-[11px] leading-relaxed text-muted">{SOURCE_NOTE}</figcaption>
    </figure>
  );
}
