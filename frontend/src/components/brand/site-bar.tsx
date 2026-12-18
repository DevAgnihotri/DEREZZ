import Link from "@/components/router-link";
import type { ReactNode } from "react";

import { BackendStatus } from "@/components/brand/backend-status";
import { Mark } from "@/components/brand/mark";
import { Wordmark } from "@/components/demo/frame";

/**
 * The floating pill header shared by the home page and the setup pages, matching the
 * review pages' header. Sticky rather than fixed, so pages need no top offset.
 */
export function SiteBar({ children, nav }: { children?: ReactNode; nav?: ReactNode }) {
  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-5">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 rounded-full border border-charcoal/[0.07] bg-surface/75 pl-3 pr-2 shadow-[0_12px_40px_-20px_rgba(23,25,35,0.35)] backdrop-blur-xl sm:pl-4">
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="DEREZZ home">
          <Mark className="size-7 text-charcoal" />
          <span className="hidden sm:inline">
            <Wordmark />
          </span>
        </Link>
        {nav}
        <div className="flex shrink-0 items-center gap-2">
          <BackendStatus />
          {children}
        </div>
      </div>
    </header>
  );
}
