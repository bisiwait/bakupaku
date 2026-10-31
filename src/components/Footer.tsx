import { Suspense } from "react";
import Link from "next/link";
import { AdminFooterLinks } from "@/components/AdminFooterLinks";

const FOOTER_LINK =
  "cursor-pointer rounded-md px-1.5 py-1 transition duration-75 [-webkit-tap-highlight-color:rgba(255,225,74,0.45)] hover:text-hazard active:bg-hazard active:text-ink";

export function Footer() {
  return (
    <footer className="mt-6 border-t border-line md:mt-16">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-5 text-sm text-muted md:gap-6 md:py-8">
        <div className="hidden">
          <p className="font-display text-base text-paper">バクパク</p>
          <p className="mt-2 max-w-xl leading-relaxed">
            コインパーキングの看板注記を転記し、予期しない料金差を事前に試算するための情報提供です。
          </p>
        </div>
        <nav className="flex flex-wrap gap-x-4 gap-y-2" aria-label="フッター">
          <Link href="/disclaimer" className={FOOTER_LINK}>
            免責事項
          </Link>
          <Link href="/terms" className={FOOTER_LINK}>
            利用規約
          </Link>
          <Link href="/privacy" className={FOOTER_LINK}>
            プライバシーポリシー
          </Link>
          <Link href="/operator" className={FOOTER_LINK}>
            運営者情報
          </Link>
          <Link href="/contact" className={FOOTER_LINK}>
            削除申請・お問い合わせ
          </Link>
          <Link href="/report" className={FOOTER_LINK}>
            現地から報告
          </Link>
          <Suspense fallback={null}>
            <AdminFooterLinks />
          </Suspense>
        </nav>
        <p>© バクパク</p>
      </div>
    </footer>
  );
}
