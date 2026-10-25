import { Suspense } from "react";
import { ReportForm } from "@/components/ReportForm";

export const metadata = {
  title: "表記を投稿",
  description: "看板に書かれていた条件と、実際の請求額を投稿します。",
};

export default function Page({ searchParams }: PageProps<"/report">) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <p className="text-sm font-bold tracking-[0.2em] text-hazard">投稿</p>
      <h1 className="mt-2 font-display text-4xl">看板の表記を残す</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        書いてほしいのは、看板の文言と請求額です。運営者の人格や意図についての文は掲載しません。
      </p>
      <div className="mt-8">
        <Suspense fallback={<p className="text-muted">フォームを準備しています…</p>}>
          <ReportGate searchParams={searchParams} />
        </Suspense>
      </div>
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
  return <ReportForm key={parking ?? "new"} initialParkingId={parking ?? ""} />;
}
