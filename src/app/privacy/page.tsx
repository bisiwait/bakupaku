import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "プライバシーポリシー",
  description: "バクパクが取得する情報、利用目的、委託先、開示などのご請求の方法です。",
};

const UPDATED = "2026年10月31日";

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">プライバシー</p>
      <h1 className="mt-2 font-display text-4xl">プライバシーポリシー</h1>
      <p className="mt-3 text-sm text-muted">
        バクパク（以下「本サービス」）が取り扱う情報についての方針です。運営者については
        <Link href="/operator" className="ml-1 text-hazard">運営者情報</Link>をご覧ください。最終更新日: {UPDATED}
      </p>
      <div className="mt-8 space-y-8 leading-relaxed text-paper/90">
        <section>
          <h2 className="font-display text-2xl">1. 取得する情報</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li>
              <strong>削除申請・お問い合わせフォーム:</strong>
              申請者の種別、対象の駐車場名、対象ページのURL、メールアドレス、申請の理由、根拠・修正内容として入力された文章。
            </li>
            <li>
              <strong>現地からの報告・投稿:</strong>
              投稿された看板などの写真と位置（現在地、写真のGPS、または地図で指定した位置）。氏名やメールアドレスは求めません。位置が分からない報告は受け付けません。投稿の受付時点では、外部の画像読み取りサービスには送りません。
            </li>
            <li>
              <strong>位置情報:</strong>
              「現在地」を使うとき、ブラウザの許可を得て周辺の駐車場検索に使います。現地からの報告では、写真の撮影場所、現在地、または投稿者が地図で指定した位置を報告データとして保存します。
            </li>
            <li>
              <strong>アクセス情報:</strong>
              IPアドレス、ブラウザの種類、閲覧したページなどが、ホスティング事業者（下記）のアクセスログに記録されます。
            </li>
            <li>
              <strong>Cookie:</strong>
              一般の利用者には、Cookie を発行しません。管理者のログインにだけ、Cookie を使います。アクセス解析や広告のためのツールは、現時点で使っていません。
            </li>
          </ul>
        </section>
        <section>
          <h2 className="font-display text-2xl">2. 利用目的</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li>削除・変更申請の内容を確認し、掲載内容を訂正・非公開にするため。</li>
            <li>必要なときに、申請者へ連絡するため（メールアドレス）。</li>
            <li>投稿された情報（写真や金額）を確認し、掲載の可否を判断するため。</li>
            <li>周辺の駐車場を表示するため（位置情報）。</li>
            <li>不正な利用や不具合を防ぎ、サービスの安全を保つため。</li>
          </ul>
          <p className="mt-2">上記以外の目的には使いません。メールアドレスを、広告や宣伝に使うことはありません。</p>
        </section>
        <section>
          <h2 className="font-display text-2xl">3. 投稿する写真について</h2>
          <p className="mt-2">
            写真には、人物の顔、車のナンバープレートなどの個人を特定できる情報が、写り込まないようにしてください。写り込みを見つけた場合は、
            <Link href="/contact" className="mx-1 text-hazard">削除申請</Link>から連絡してください。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">4. 委託先・外部サービス</h2>
          <p className="mt-2">本サービスは、次の外部サービスを利用して運営しています。これらのサーバーは、日本国外にある場合があります。</p>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li>Vercel（ウェブサイトの配信とアクセスログ）</li>
            <li>Supabase（データベースと画像の保管）</li>
            <li>Google（Gemini）: 管理者が看板を確認するとき、および運営の巡回・一括読み取りのときに画像が送信されます。一般の投稿の受付では使いません。</li>
            <li>OpenFreeMap: 地図の表示のために、ブラウザから地図データが取得されます。その際、IPアドレスが先方に伝わります。</li>
          </ul>
          <p className="mt-2">
            これらの事業者には、利用目的の範囲で、必要な情報の取り扱いを任せています。それぞれの事業者の方針に従って管理されます。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">5. 第三者への提供</h2>
          <p className="mt-2">
            次の場合を除いて、取得した個人情報を、本人の同意なく第三者に提供しません。
          </p>
          <ul className="mt-2 list-disc space-y-2 pl-5">
            <li>法令に基づく場合（裁判所の命令や、法律に基づく開示請求など）</li>
            <li>人の生命、身体または財産の保護のために必要で、本人の同意を得ることが難しい場合</li>
          </ul>
        </section>
        <section>
          <h2 className="font-display text-2xl">6. 保存期間</h2>
          <p className="mt-2">
            削除・変更申請とそのメールアドレスは、対応が終わってから約1年を目安に、削除します。投稿された写真は、掲載の可否を判断するために必要な期間、保管します。
            アクセスログは、ホスティング事業者の定める期間に従います。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">7. 安全管理</h2>
          <p className="mt-2">
            管理画面は、パスワードで保護し、管理者だけが利用できるようにしています。データベースへのアクセスは、必要な範囲に限っています。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">8. 開示・訂正・削除などのご請求</h2>
          <p className="mt-2">
            ご自身の個人情報について、開示、訂正、利用停止、削除をご希望の場合は、
            <Link href="/contact" className="mx-1 text-hazard">削除申請・お問い合わせ</Link>
            からご連絡ください。申請したときと同じメールアドレスでご連絡をいただくなど、本人確認をさせていただくことがあります。内容を確認のうえ、法令に従って、遅滞なく対応します。
          </p>
        </section>
        <section>
          <h2 className="font-display text-2xl">9. 方針の変更</h2>
          <p className="mt-2">
            この方針は、必要に応じて見直します。変更するときは、このページを更新し、更新日を書き換えます。
          </p>
        </section>
      </div>
    </article>
  );
}
