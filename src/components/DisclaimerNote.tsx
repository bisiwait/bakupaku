import Link from "next/link";

export function DisclaimerNote() {
  return (
    <aside className="mx-auto mb-4 max-w-6xl px-4">
      <div className="rounded-3xl border border-line bg-asphalt-2 p-5 text-sm leading-relaxed text-muted">
        表示は看板の客観的な表記と、その表記を前提にした計算結果です。事業者の違法性や不当性は断定しません。計算は法律相談ではありません。
        <Link href="/disclaimer" className="ml-2 text-hazard">
          免責事項を読む
        </Link>
      </div>
    </aside>
  );
}
