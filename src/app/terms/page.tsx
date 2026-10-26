import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "利用規約",
  description: "バクパクの目的、掲載情報の扱い、用語、および免責です。",
};

export default function TermsPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">利用規約</p>
      <h1 className="mt-2 font-display text-4xl">バクパクを使うときの約束</h1>
      <p className="mt-3 text-sm text-muted">
        免責の要点は<Link href="/disclaimer" className="ml-1 text-hazard">免責事項</Link>にも記載しています。
      </p>
      <div className="mt-8 space-y-8 leading-relaxed text-paper/90">
        <section>
          <h2 className="font-display text-2xl">1. 目的</h2>
          <p className="mt-2">
            本サービスは、コインパーキングの利用条件や看板の注記の理解を補助し、利用者の予期しない料金の違いを未然に減らすための、客観的な情報提供です。公益上の注意喚起を目的とし、特定事業者の評価や排除を目的としません。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">2. 掲載情報</h2>
          <p className="mt-2">
            掲載情報は、現地の看板表記、公開情報、および利用者からの投稿・口コミに基づきます。特定事業者への誹謗中傷や営業妨害を意図するものではありません。投稿や口コミは、投稿者の記述として扱い、運営者が事実だと認定したことを意味しません。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">3. 用語</h2>
          <p className="mt-2">
            サービス内の「リスク」「注記」「上限適用外」などの表現は、複雑な料金体系や、特定日・日付の区切りによって上限が適用されない構造を指す便宜上の呼び方です。事業者の違法性や不当性を断定するものではありません。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">4. 利用者の確認</h2>
          <p className="mt-2">
            現地看板の料金改定、撤去、一時的な条件変更により、実際の請求額と試算額が異なることがあります。駐車場を利用するときは、必ず現地の看板と精算機の表示を確認してください。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">5. 投稿の制限</h2>
          <p className="mt-2">
            利用者は、看板の表記や支払額など、確認できる事実を投稿できます。運営者や従業員の人格を攻撃する文、違法性を断定する文は掲載しません。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">6. 修正と削除</h2>
          <p className="mt-2">
            権利者および利用者は、<Link href="/contact" className="text-hazard">削除申請</Link>から、料金改定、閉鎖、事実誤認などの連絡ができます。運営者は、事実とその根拠（現在の看板の写真、公式資料のURLなど）を確認できた内容について、順次、訂正または非公開にします。根拠のないご依頼や、評価・感情の表明のみのご連絡には、対応しません。詳しくは<Link href="/legal" className="text-hazard">対応方針</Link>をご覧ください。運営者は、<Link href="/operator" className="text-hazard">運営者情報</Link>に記載のとおりです。個人情報は、<Link href="/privacy" className="text-hazard">プライバシーポリシー</Link>に従って取り扱います。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">7. 免責</h2>
          <p className="mt-2">
            当サイトの利用によって生じたいかなる損害についても、運営者は一切の責任を負いません。本サービスは法律相談を提供しません。
          </p>
        </section>
      </div>
    </article>
  );
}
