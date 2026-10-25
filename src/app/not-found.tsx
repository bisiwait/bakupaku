import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-xl flex-col items-start justify-center gap-4 px-4 py-20">
      <p className="font-display text-3xl">ページがありません</p>
      <Link href="/" className="rounded-full bg-hazard px-5 py-3 font-bold text-ink">
        地図へ戻る
      </Link>
    </div>
  );
}
