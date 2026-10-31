import Link from "next/link";

export function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-asphalt/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-3 sm:gap-3 sm:px-4 md:h-16">
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-md bg-hazard font-display text-sm text-ink">爆</span>
          <span className="leading-tight">
            <span className="block font-display text-lg tracking-wide">バクパク</span>
            <span className="hidden text-[10px] tracking-[0.2em] text-muted">BAKUPAKU</span>
          </span>
        </Link>
        <p className="hidden min-w-0 truncate text-xs leading-snug text-paper/90 sm:block sm:text-sm">
          看板表記の落とし穴にはまらないために
        </p>
        <div id="header-search" className="min-w-0 flex-1 sm:hidden" />
      </div>
    </header>
  );
}
