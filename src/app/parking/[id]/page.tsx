import { Suspense } from "react";
import { ParkingBody } from "@/components/ParkingBody";

export const metadata = {
  title: "看板の表記",
  description: "看板に書かれた例外条件と、その条件で計算した料金です。",
};

export default function Page({ params }: PageProps<"/parking/[id]">) {
  return (
    <Suspense fallback={<p className="mx-auto max-w-6xl px-4 py-16 text-muted">看板を読み込んでいます…</p>}>
      <ParkingBody params={params} />
    </Suspense>
  );
}
