import Link from "next/link";
import { CorrectionPolicy } from "@/components/CorrectionPolicy";

export const metadata = {
  title: "免責とデータの考え方",
  description: "バクパクが示すもの、示さないもの、計算の前提です。",
};

export default function LegalPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">免責</p>
      <h1 className="mt-2 font-display text-4xl">示すものと、示さないもの</h1>
      <p className="mt-3 text-sm text-muted">
        正式な免責は<Link href="/disclaimer" className="ml-1 text-hazard">免責事項</Link>、利用条件は
        <Link href="/terms" className="ml-1 text-hazard">利用規約</Link>に記載しています。
      </p>
      <div className="mt-8 space-y-8 leading-relaxed text-paper/90">
        <section>
          <h2 className="font-display text-2xl">示すもの</h2>
          <p className="mt-2">
            看板に書かれている料金と例外条件の転記、そしてその転記を前提にした計算結果です。投稿も、表記または支払額の事実に限る前提です。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">示さないもの</h2>
          <p className="mt-2">
            運営者や従業員の人格を攻撃する表現、違法だと断定する表現は扱いません。危険度の色は、上限が外れやすい条件がいくつ重なるかの表示です。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">計算の前提</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li>時刻は日本時間です。</li>
            <li>期待額は、最大料金が滞在全体に1回だけ効くものとして計算します。</li>
            <li>24時リセットがある場合は、0時で暦日ごとに切り上げ、上限も日ごとに見ます。</li>
            <li>特定日は、土日と2025年から2027年の国民の祝日・振替休日・国民の休日です。</li>
            <li>再入庫、または上限対象外の車室を選ぶと、その条件の最大料金は使いません。</li>
          </ul>
          <p className="mt-2">
            実際の看板は、端数の切り方や祝日の範囲が地点ごとに違います。結果は見積もりであり、請求の確定や法律相談ではありません。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">サンプルデータ</h2>
          <p className="mt-2">
            Supabaseを設定していないときは、東京近郊の架空地点を表示します。名前に「サンプル」とあり、実在の駐車場や運営者を指しません。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">投稿</h2>
          <p className="mt-2">
            写真と、表記または金額が分かるコメントが必要です。公開用のデータベースでは、承認フラグで後から非表示にできます。本番運用の前に、投稿者の認証と審査を足してください。
          </p>
        </section>
      </div>
      <CorrectionPolicy />
      <p className="mt-4 text-sm text-muted">
        訂正の申請は<Link href="/contact" className="ml-1 text-hazard">削除申請・お問い合わせ</Link>からお願いします。
      </p>
    </article>
  );
}
