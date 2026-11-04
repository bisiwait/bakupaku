import Link from "next/link";
import { RemovalLink } from "@/components/RemovalLink";
import { ReviewQuote } from "@/components/ReviewQuote";
import { DamageAmount } from "@/components/DamageAmount";
import { ParkingPhoto } from "@/components/ParkingPhoto";
import { SignPhotoNotice } from "@/components/SignPhotoNotice";
import { DangerBadge, TrapBadge } from "@/components/TrapBadge";
import { PublicEstimateSourceNote } from "@/components/SignDataSourceBadge";
import { ShareOnX } from "@/components/ShareOnX";
import { GoogleMapsLink } from "@/components/GoogleMapsLink";
import { SignBoard } from "@/components/SignBoard";
import { sanitizePublicText } from "@/lib/public-text";
import { formatYen } from "@/lib/format";
import { reservationSearchLinks } from "@/lib/share-copy";
import { DANGER_META, TRAP_META } from "@/lib/traps";
import type { DataSource, Parking } from "@/lib/types";

export function ParkingSheet({ parking, source }: { parking: Parking; source: DataSource }) {
  const links = reservationSearchLinks(parking);
  const priceLabel = parking.preset ? formatYen(parking.preset.capAmount) : "要確認";

  return (
    <article className="mx-auto flex min-h-[calc(100vh-8rem)] max-w-3xl flex-col px-4 py-8">
      <Link href={`/?parking=${parking.id}#map`} className="text-sm text-muted hover:text-hazard">
        地図でこの地点を中心に見る
      </Link>
      {source === "seed" ? (
        <p className="mt-4 rounded-2xl border border-hazard/40 bg-hazard/10 px-4 py-3 text-sm">
          この地点は動作確認用の架空サンプルです。実在の施設の評価ではありません。
        </p>
      ) : null}
      <header className="mt-6">
        <DangerBadge level={parking.danger_level} />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <h1 className="font-display text-4xl leading-tight sm:text-5xl">{parking.name}</h1>
          <GoogleMapsLink lat={parking.latitude} lng={parking.longitude} name={parking.name} address={parking.address} />
        </div>
        <p className="mt-2 text-sm text-muted">{parking.address}</p>
        <p className="text-sm text-muted">{DANGER_META[parking.danger_level].hint}</p>
      </header>
      <DamageAmount damage={parking.estimated_damage} traps={parking.trap_types} variant="hero" />
      {source === "supabase" ? <PublicEstimateSourceNote parking={parking} /> : null}
      <div className="mt-8">
        <SignBoard
          priceLabel={priceLabel}
          footnote={sanitizePublicText(parking.quoted_text || parking.summary_warning)}
          enlargeable
        />
      </div>
      {parking.quoted_text ? <ReviewQuote text={parking.quoted_text} /> : null}
      <p className="mt-8 text-sm leading-relaxed">{parking.summary_warning}</p>
      <ul className="mt-4 flex flex-wrap gap-2">
        {parking.trap_types.map((trap) => (
          <li key={trap} className="rounded-2xl border border-line px-3 py-2">
            <TrapBadge trap={trap} />
            <p className="mt-2 max-w-xs text-xs leading-relaxed text-muted">{TRAP_META[trap].description}</p>
          </li>
        ))}
      </ul>
      {parking.photo_url ? <ParkingPhoto src={parking.photo_url} /> : null}
      <SignPhotoNotice parking={parking} />
      <div className="mt-8 flex flex-wrap gap-3">
        <ShareOnX name={parking.name} damage={parking.estimated_damage} traps={parking.trap_types} path={`/p/${parking.id}`} />
        <Link href={`/parking/${parking.id}`} className="rounded-full border border-line px-4 py-2 text-sm">
          試算ページを開く
        </Link>
      </div>
      <section className="mt-10 rounded-3xl border border-line bg-panel p-5">
        <h2 className="font-display text-2xl">近隣の予約駐車場を探す</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          送客用の検索リンクです。アフィリエイトIDは入っていません。コインパーキングの看板とは別の、予約できる駐車場を探す入口です。
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a href={links.akippa} target="_blank" rel="noreferrer" className="rounded-full bg-hazard px-4 py-2 text-sm font-bold text-ink">
            akippaで探す
          </a>
          <a href={links.tokuP} target="_blank" rel="noreferrer" className="rounded-full border border-line px-4 py-2 text-sm">
            特Pでこの位置を探す
          </a>
        </div>
      </section>
      <RemovalLink name={parking.name} id={parking.id} />
    </article>
  );
}
