import Link from "next/link";

export default function ParkingNotFound() {
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-xl flex-col items-start justify-center gap-4 px-4 py-20">
      <p className="font-display text-3xl">その地点は見つかりません</p>
      <p className="text-muted">削除されたか、IDが違います。</p>
      <Link href="/#map" className="rounded-full bg-hazard px-5 py-3 font-bold text-ink">
        地図へ戻る
      </Link>
    </div>
  );
}
