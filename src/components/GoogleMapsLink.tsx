import { MapPin } from "lucide-react";
import { googleMapsUrl } from "@/lib/share-copy";

export function GoogleMapsLink({
  lat,
  lng,
  className = "mt-1 inline-flex items-center gap-1 text-xs font-bold text-muted hover:text-hazard active:text-hazard",
}: {
  lat: number;
  lng: number;
  className?: string;
}) {
  const href = googleMapsUrl(lat, lng);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
      Google マップ
      <span className="sr-only">でこの位置を開く</span>
    </a>
  );
}
