import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "免責事項",
  description: "バクパクが提供する情報の範囲と、利用にあたっての免責です。",
};

export default function DisclaimerPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">免責事項</p>
      <h1 className="mt-2 font-display text-4xl">情報の範囲と責任</h1>
      <p className="mt-3 text-sm text-muted">
        利用条件の全体は<Link href="/terms" className="ml-1 text-hazard">利用規約</Link>にまとめています。掲載の修正と取り下げは
        <Link href="/contact" className="ml-1 text-hazard">削除申請</Link>から受け付けます。
      </p>
      <div className="mt-8 space-y-8 leading-relaxed text-paper/90">
        <section>
          <h2 className="font-display text-2xl">サービスの目的</h2>
          <p className="mt-2">
            バクパクは、コインパーキングの利用条件や看板の注記を読み取ることを補助し、利用者が予期しない料金の違いを事前に把握するための、客観的な情報提供です。特定の事業者の信用を毀損することや、営業を妨げることは目的としていません。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">掲載している事実</h2>
          <p className="mt-2">
            掲載情報は、現地の看板表記、公開されている情報、および利用者からの投稿や口コミに基づきます。特定の事業者への誹謗中傷や営業妨害を意図するものではありません。口コミは投稿者の記述であり、当サービスの認定ではありません。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">用語</h2>
          <p className="mt-2">
            「リスク」「注記」「上限適用外」などの表現は、最大料金が滞在の全体に適用されない条件や、見落としやすい料金の区切りを指す便宜上の呼び方です。事業者の違法性や不当性を断定するものではありません。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">免責</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li>現地看板の料金改定、撤去、一時的な条件変更により、実際の請求額と試算額が異なることがあります。</li>
            <li>利用するときは、必ず現地の看板と精算機の表示を確認してください。</li>
            <li>試算は見積もりであり、請求の確定、契約の解釈、法律相談ではありません。</li>
            <li>当サイトの利用によって生じた損害について、運営者は一切の責任を負いません。</li>
          </ul>
        </section>
      </div>
    </article>
  );
}
