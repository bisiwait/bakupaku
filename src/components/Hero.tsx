import { SignBoard } from "@/components/SignBoard";
import Link from "next/link";

export function Hero() {
  return (
    <section className="hero-grid border-b border-line">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 lg:grid-cols-[1.15fr_0.85fr] lg:py-24">
        <div>
          <p className="text-sm font-bold tracking-[0.25em] text-hazard">看板注記の確認マップ</p>
          <h1 className="mt-4 font-display text-5xl leading-[1.15] sm:text-6xl lg:text-7xl">
            その看板、
            <br />
            注記まで<span className="text-hazard">確認。</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-paper/90">
            コインパーキングの料金条件を、停める前に読み取るための情報提供です。
          </p>
          <p className="mt-4 max-w-xl leading-relaxed text-muted">
            大きく書かれた「最大料金」のほかに、当日24時リセット、特定日除外、1回限り、車室限定といった注記があります。停める前に、注記どおりの請求額を計算します。
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/#map" className="rounded-full bg-hazard px-5 py-3 font-bold text-ink">
              地図で条件を見る
            </Link>
            <Link href="/#simulate" className="rounded-full border border-line px-5 py-3 font-bold">
              料金を試算する
            </Link>
          </div>
          <p className="mt-6 text-xs leading-relaxed text-muted">
            「リスク」「注記」は、上限が適用されない条件を指す便宜上の呼び方です。事業者の違法性や不当性は断定しません。
          </p>
        </div>
        <div className="pb-6">
          <SignBoard
            priceLabel="1,200円"
            footnote="平日8:00〜20:00の入庫に限る。土日祝および時間外は最大料金の適用なし。日付をまたぐ場合は翌日0時で区切る。再入庫は新規。1〜8番車室のみ。"
            enlargeable
          />
        </div>
      </div>
    </section>
  );
}
