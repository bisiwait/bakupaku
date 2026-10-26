import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "運営者情報",
  description: "バクパクの運営者と、連絡の方法です。",
};

export default function OperatorPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">運営</p>
      <h1 className="mt-2 font-display text-4xl">運営者情報</h1>
      <p className="mt-3 text-sm text-muted">
        本サービスの運営者と、ご連絡の方法です。個人情報の取り扱いは
        <Link href="/privacy" className="ml-1 text-hazard">プライバシーポリシー</Link>に記載しています。
      </p>
      <dl className="mt-8 divide-y divide-line rounded-3xl border border-line bg-panel">
        <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
          <dt className="text-sm font-bold text-muted">サービス名</dt>
          <dd>バクパク（BAKUPAKU）</dd>
        </div>
        <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
          <dt className="text-sm font-bold text-muted">運営者</dt>
          <dd>バクパク運営（個人）</dd>
        </div>
        <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
          <dt className="text-sm font-bold text-muted">連絡窓口</dt>
          <dd>
            <Link href="/contact" className="text-hazard">
              削除申請・お問い合わせフォーム
            </Link>
            （掲載内容の訂正・取り下げ、個人情報に関するご請求は、すべてこのフォームから受け付けます）
          </dd>
        </div>
        <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
          <dt className="text-sm font-bold text-muted">氏名・所在地</dt>
          <dd>
            公表していません。個人情報の開示などのご請求や、法令に基づくご請求があった場合は、本人確認や手続きのうえ、遅滞なく回答します。
          </dd>
        </div>
        <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
          <dt className="text-sm font-bold text-muted">サービスの内容</dt>
          <dd>
            コインパーキングの看板の記載を転記し、料金の違いを試算する、情報提供サービスです。現時点で、利用は無料で、広告や有料の機能はありません。
          </dd>
        </div>
        <div className="grid gap-1 px-5 py-4 sm:grid-cols-[10rem_1fr] sm:gap-4">
          <dt className="text-sm font-bold text-muted">掲載の考え方</dt>
          <dd>
            看板に書かれている内容の客観的な転記と試算です。事業者への評価や断定は行いません。詳しくは
            <Link href="/legal" className="mx-1 text-hazard">免責とデータの考え方</Link>と
            <Link href="/terms" className="mx-1 text-hazard">利用規約</Link>をご覧ください。
          </dd>
        </div>
      </dl>
      <p className="mt-6 text-sm leading-relaxed text-muted">
        訂正のご連絡には、事実と根拠（現在の看板の写真、公式の料金案内のURLなど）を添えてください。根拠のないご依頼や、評価・感情の表明のみのご連絡には、お応えできません。
      </p>
    </article>
  );
}
