import { hasBillableDamage, missingDamageNote } from "@/lib/damage-note";
import { sanitizePublicText } from "@/lib/public-text";
import type { TrapType } from "@/lib/types";

export function parkingShareTitle(name: string, damage: number | null, traps: readonly TrapType[] = []): string {
  if (hasBillableDamage(damage)) {
    const yen = Math.round(damage).toLocaleString("ja-JP");
    return `【注意】${name}の看板注記・想定差額+${yen}円 | バクパク`;
  }
  return `【注意】${name}の看板注記・${missingDamageNote(traps)} | バクパク`;
}

export function parkingShareDescription(summary: string, quote: string | null): string {
  const cleanedSummary = sanitizePublicText(summary);
  const cleanedQuote = quote ? sanitizePublicText(quote) : "";
  const text = cleanedQuote ? `${cleanedSummary}（投稿の抜粋: 「${cleanedQuote}」）` : cleanedSummary;
  const chars = Array.from(text);
  if (chars.length <= 300) return text;
  return `${chars.slice(0, 299).join("")}…`;
}

/** 登録座標をピンにした Google マップ。検索ではなく、その位置へ飛ばす。 */
export function googleMapsUrl(lat: number, lng: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

export function reservationSearchLinks(parking: { address: string | null; latitude: number; longitude: number; name: string }) {
  const keyword = (parking.address ?? parking.name).replace(/（.*?）/g, "").trim() || parking.name;
  const label = encodeURIComponent(keyword);
  return {
    akippa: `https://www.akippa.com/?keyword=${label}`,
    tokuP: `https://toku-p.earth-car.com/parking-search/${parking.latitude}-${parking.longitude}-16/${label}`,
  };
}
