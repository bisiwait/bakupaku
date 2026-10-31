import { Suspense } from "react";
import { ApprovedReports } from "@/components/ApprovedReports";
import { ReportModal } from "@/components/ReportModal";

export const metadata = {
  title: "被害を報告",
  description: "看板の写真を送ると、書かれている条件を読み取ります。",
  robots: { index: false, follow: false },
};

export default function Page({ searchParams }: PageProps<"/report">) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">投稿</p>
      <h1 className="mt-2 font-display text-4xl">看板の写真を送る</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        現地で料金表を1枚撮るか、アルバムから選んで送ってください。看板の条件と位置を記録します。位置が分からない写真は受け付けません。確認が終わるまで地図には出ません。
      </p>
      <div className="mt-8">
        <Suspense fallback={<p className="text-muted">フォームを準備しています…</p>}>
          <ReportGate searchParams={searchParams} />
        </Suspense>
      </div>
      <Suspense fallback={<p className="mt-10 text-sm text-muted">確認済みの報告を読み込んでいます…</p>}>
        <ApprovedReports />
      </Suspense>
    </div>
  );
}

async function ReportGate({
  searchParams,
}: {
  searchParams: Promise<{ parking?: string | string[] }>;
}) {
  const params = await searchParams;
  const parking = Array.isArray(params.parking) ? params.parking[0] : params.parking;
  return <ReportModal key={parking ?? "new"} open parkingId={parking ?? ""} />;
}
