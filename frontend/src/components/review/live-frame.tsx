import { MotionConfig } from "motion/react";
import Link from "@/components/router-link";
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";

import { Mark } from "@/components/brand/mark";
import { Wordmark } from "@/components/demo/frame";

import { AiTeamDialogButton } from "@/components/ai-team-dialog";
import { LiveLabel } from "./live-label";

/**
 * The bright shell for real AI output. It shares the prototype's theme (the
 * `demo-root` class scopes it) but not its "Demo · scripted" label or its scripted state:
 * nothing on these pages is sample data.
 */
export function LiveFrame({ children, model }: { children: ReactNode; model?: string }) {
  const { pathname } = useLocation();
  const hideAiTeam = pathname.startsWith("/review");
  return (
    <MotionConfig reducedMotion="user">
      <div className="demo-root relative isolate flex min-h-svh flex-1 flex-col font-sans text-charcoal antialiased">
        <a
          href="#review-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-raised focus:px-4 focus:py-2 focus:text-white"
        >
          Skip to content
        </a>
        <header className="fixed inset-x-0 top-0 z-40 px-3 pt-3 sm:px-5">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 rounded-full border border-charcoal/[0.07] bg-surface/75 pl-3 pr-2 shadow-[0_12px_40px_-20px_rgba(23,25,35,0.35)] backdrop-blur-xl sm:pl-4">
            <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="DEREZZ home">
              <Mark className="size-7 text-charcoal" />
              <span className="hidden sm:inline">
                <Wordmark />
              </span>
            </Link>
            <div className="flex items-center gap-2">
              {hideAiTeam ? null : <AiTeamDialogButton />}
              <LiveLabel model={model} />
            </div>
          </div>
        </header>
        <main id="review-main" className="relative flex flex-1 flex-col">
          {children}
        </main>
      </div>
    </MotionConfig>
  );
}
