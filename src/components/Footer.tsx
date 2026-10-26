import { Suspense } from "react";
import Link from "next/link";
import { AdminFooterLinks } from "@/components/AdminFooterLinks";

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
          <Link href="/disclaimer" className="hover:text-hazard">
            免責事項
          </Link>
          <Link href="/terms" className="hover:text-hazard">
            利用規約
          </Link>
          <Link href="/privacy" className="hover:text-hazard">
            プライバシーポリシー
          </Link>
          <Link href="/operator" className="hover:text-hazard">
            運営者情報
          </Link>
          <Link href="/contact" className="hover:text-hazard">
            削除申請・お問い合わせ
          </Link>
          <Link href="/report" className="hover:text-hazard">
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
