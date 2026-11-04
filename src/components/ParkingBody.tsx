import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isAdminSession } from "@/lib/admin-session";
import { DamageAmount } from "@/components/DamageAmount";
import { ParkingPhoto } from "@/components/ParkingPhoto";
import { SignPhotoNotice } from "@/components/SignPhotoNotice";
import { MobileFold } from "@/components/MobileFold";
import { RemovalLink } from "@/components/RemovalLink";
import { DangerBadge, TrapBadge } from "@/components/TrapBadge";
import { PublicEstimateSourceNote } from "@/components/SignDataSourceBadge";
import { SignBoard } from "@/components/SignBoard";
import { GoogleMapsLink } from "@/components/GoogleMapsLink";
import { Simulator } from "@/components/Simulator";
import { formatYen } from "@/lib/format";
import { sanitizePublicText } from "@/lib/public-text";
import { hasBillableDamage } from "@/lib/damage-note";
import { extractRates } from "@/lib/kanban-ocr";
import { getParkingDetail } from "@/lib/repository";
import { DANGER_META, TRAP_META } from "@/lib/traps";

export async function ParkingBody({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // 管理者としてログインしているときだけ、非公開の駐車場も確認用に開ける。
  const isAdmin = isAdminSession((await cookies()).get("admin_session")?.value);
  const detail = await getParkingDetail(id, { includeInactive: isAdmin });
  if (detail.status === "missing") notFound();
  if (detail.status === "error") throw new Error(detail.message);

  const { parking, reports, source } = detail;
  const hidden = isAdmin && detail.hidden === true;
  const priceLabel = parking.preset ? formatYen(parking.preset.capAmount) : "要確認";
  const footnote = sanitizePublicText(parking.quoted_text || parking.summary_warning);
  const conditionText = parking.summary_warning.trim();
  const showConditionText = Boolean(conditionText) && conditionText !== footnote;

  return (
    <article className="mx-auto max-w-6xl px-4 py-10">
      <Link href={`/?parking=${parking.id}#map`} className="text-sm text-muted hover:text-hazard">
        ← 戻る
      </Link>
      {hidden ? (
        <p role="status" className="mt-4 rounded-2xl border border-zinc-500 bg-zinc-700/40 px-4 py-3 text-sm">
          この駐車場は非公開です。管理者としてログインしているため、確認用に表示しています。一般の利用者には見えません。
        </p>
      ) : null}
      {source === "seed" ? (
        <p className="mt-4 rounded-2xl border border-hazard/40 bg-hazard/10 px-4 py-3 text-sm">
          この地点は動作確認用の架空サンプルです。実在の施設の評価ではありません。
        </p>
      ) : null}
      <header className="mt-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <DangerBadge level={parking.danger_level} />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <h1 className="font-display text-4xl sm:text-5xl">{parking.name}</h1>
              <GoogleMapsLink lat={parking.latitude} lng={parking.longitude} name={parking.name} address={parking.address} />
            </div>
            <p className="mt-2 text-sm text-muted">{parking.address}</p>
            <p className="text-sm text-muted">記載名: {parking.operator_name ?? "なし"}</p>
          </div>
          {hasBillableDamage(parking.estimated_damage) ? (
            <DamageAmount damage={parking.estimated_damage} traps={parking.trap_types} />
          ) : null}
        </div>
        {hasBillableDamage(parking.estimated_damage) ? null : (
          <DamageAmount damage={parking.estimated_damage} traps={parking.trap_types} />
        )}
        {source === "supabase" ? <PublicEstimateSourceNote parking={parking} /> : null}
      </header>
      <p className="mt-4 max-w-2xl text-sm text-muted">{DANGER_META[parking.danger_level].hint}</p>
      <div className="mt-8 grid gap-8 lg:grid-cols-[0.9fr_1.1fr]">
        <div>
          <SignBoard
            priceLabel={priceLabel}
            footnote={footnote}
            defaultEnlarged
          />
          {parking.quoted_text ? (
            <p className="mt-3 text-[11px] leading-relaxed text-muted">
              ※Google マップ上の一般ユーザーによる投稿情報（事実確認を推奨）
            </p>
          ) : null}
          {parking.photo_url ? <ParkingPhoto src={parking.photo_url} postedLabel={parking.photo_posted_label} /> : null}
          <SignPhotoNotice parking={parking} />
        </div>
        <div>
          <h2 className="font-display text-2xl">条件</h2>
          {showConditionText ? <p className="mt-3 text-sm leading-relaxed text-muted">{conditionText}</p> : null}
          <ul className="mt-4 space-y-3">
            {parking.trap_types.map((trap) => (
              <li key={trap} className="rounded-2xl border border-line p-4">
                <TrapBadge trap={trap} />
                <p className="mt-2 text-sm leading-relaxed">{TRAP_META[trap].description}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <MobileFold
        id="simulate"
        title="入庫前の試算"
        description={
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
            停め方と看板の料金を選ぶと、大きい文字どおりの料金と、小さい注記を含めた料金を比べられます。
          </p>
        }
      >
        <Simulator
          key={parking.id}
          parkingName={parking.name}
          preset={parking.preset}
          initialTraps={parking.trap_types}
          signRates={parking.preset ? null : extractRates({ text: `${parking.summary_warning}\n${parking.quoted_text ?? ""}` })}
        />
      </MobileFold>
      <section className="mt-12">
        <div className="flex items-end justify-between gap-3">
          <h2 className="font-display text-3xl">表記メモ</h2>
          <Link href={`/report?parking=${parking.id}`} className="rounded-full bg-hazard px-4 py-2 text-sm font-bold text-ink">
            この看板を報告
          </Link>
        </div>
        {reports.length === 0 ? (
          <p className="mt-4 text-sm text-muted">この地点の表記メモはまだありません。</p>
        ) : (
          <ul className="mt-4 grid gap-4">
            {reports.map((report) => (
              <li key={report.id} className="rounded-3xl border border-line p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
                  <span>
                    {new Intl.DateTimeFormat("ja-JP", {
                      timeZone: "Asia/Tokyo",
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    }).format(new Date(report.created_at))}
                  </span>
                  {report.actual_paid_amount != null ? <span>支払額 {formatYen(report.actual_paid_amount)}</span> : null}
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {report.trap_types.map((trap) => (
                    <TrapBadge key={trap} trap={trap} />
                  ))}
                </div>
                <p className="mt-3 leading-relaxed">{report.comment}</p>
                {/* 投稿画像は任意の https URL または data URL なので next/image の許可リストに載せられない。 */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={report.photo_url} alt="投稿された看板の控え" className="mt-3 max-h-56 rounded-2xl border border-line object-contain" />
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="mt-10 text-xs leading-relaxed text-muted">
        このページは看板の表記と計算結果を示すもので、施設の評価ではありません。看板が更新されている可能性があります。
      </p>
      <RemovalLink name={parking.name} id={parking.id} />
    </article>
  );
}
