"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

const MOBILE_QUERY = "(max-width: 767px)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(MOBILE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

function isMobile() {
  return window.matchMedia(MOBILE_QUERY).matches;
}

export function MobileFold({
  id,
  title,
  description,
  children,
}: {
  id?: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  const fold = useSyncExternalStore(subscribe, isMobile, () => true);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!id) return;
    if (window.location.hash === `#${id}`) setOpen(true);
  }, [id]);

  if (!fold) {
    return (
      <section id={id} className="mt-12 scroll-mt-20">
        <h2 className="font-display text-3xl">{title}</h2>
        {description}
        <div className="mt-6">{children}</div>
      </section>
    );
  }

  return (
    <details
      id={id}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group mt-12 scroll-mt-20 rounded-2xl border border-line bg-panel/40"
    >
      <summary className="cursor-pointer list-none px-4 py-4 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center justify-between gap-3">
          <span className="font-display text-2xl">{title}</span>
          <ChevronDown className="shrink-0 text-muted transition-transform group-open:rotate-180" size={22} aria-hidden="true" />
        </span>
      </summary>
      <div className="border-t border-line px-4 pb-4">
        {description}
        <div className="mt-6">{children}</div>
      </div>
    </details>
  );
}
