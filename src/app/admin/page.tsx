import { AdminSignDesk } from "@/components/AdminSignDesk";
import { ScrapeGrowth } from "@/components/ScrapeGrowth";

export const metadata = {
  title: "看板の確認",
  description: "看板写真を確認し、その駐車場の表記だけを更新します。",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">管理</p>
      <h1 className="mt-2 font-display text-4xl">看板を確認して反映する</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        駐車場を選び、料金表の写真を読み取ります。内容を確認して保存すると、その駐車場だけ地図の表記が変わります。写真そのものは保存しません。
      </p>
      <div className="mt-8 space-y-8">
        <ScrapeGrowth />
        <AdminSignDesk />
      </div>
    </div>
  );
}
