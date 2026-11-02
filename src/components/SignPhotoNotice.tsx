import Link from "next/link";
import type { Parking } from "@/lib/types";

/**
 * 看板の写真を公開しない駐車場に出す案内。写真の代わりに、読み取った事実の扱いと、
 * Google マップで確認するためのリンクを示す。写真が表示される場合（サンプルなど）は何も出さない。
 */
export function SignPhotoNotice({
  parking,
}: {
  parking: Pick<Parking, "id" | "name" | "address" | "photo_url" | "photo_posted_label">;
}) {
  if (parking.photo_url) return null;
  const query = [parking.name, parking.address].filter(Boolean).join(" ").trim();
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

  return (
    <aside className="mt-6 rounded-2xl border border-line bg-panel/60 p-4 text-sm leading-relaxed" aria-label="看板の写真について">
      <p className="font-bold">看板の写真は掲載していません</p>
      <p className="mt-1 text-muted">
        料金や注記は、看板に書かれていた内容の転記です。看板は改定されることがあるため、入庫前に、現地の看板と精算機の表示で必ず確認してください。
      </p>
      {parking.photo_posted_label ? (
        <p className="mt-1 text-xs text-muted">転記のもとにした写真の投稿時期: {parking.photo_posted_label}</p>
      ) : null}
      <p className="mt-3">
        <Link
          href={`/report?parking=${parking.id}`}
          className="inline-block rounded-full border border-hazard px-4 py-2 text-sm font-bold text-hazard hover:bg-hazard/10"
        >
          最新の看板写真を送る（確認後にデータを更新）
        </Link>
      </p>
      <p className="mt-3">
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block rounded-full border border-line px-4 py-2 text-sm font-bold hover:text-hazard"
        >
          Google マップで場所と写真を確認する（外部サイト）
        </a>
      </p>
    </aside>
  );
}
