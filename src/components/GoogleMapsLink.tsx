import { Globe } from "lucide-react";
import { googleMapsUrl } from "@/lib/share-copy";

const ICON_CLASS =
  "inline-flex shrink-0 items-center justify-center rounded-full p-1.5 text-muted hover:bg-hazard/10 hover:text-hazard active:bg-hazard/20 active:text-hazard";

export function GoogleMapsLink({
  lat,
  lng,
  name,
  address = null,
  className = ICON_CLASS,
}: {
  lat: number;
  lng: number;
  name: string;
  address?: string | null;
  className?: string;
}) {
  const href = googleMapsUrl(lat, lng, { name, address });
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      title="Google マップでこの駐車場を開く"
    >
      <Globe className="h-4 w-4 shrink-0" aria-hidden />
      <span className="sr-only">Google マップでこの駐車場を開く</span>
    </a>
  );
}
