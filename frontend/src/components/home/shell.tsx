import { MotionConfig } from "motion/react";
import Link from "@/components/router-link";
import { usePathname } from "@/lib/navigation";
import type { MouseEvent, ReactNode } from "react";

import { Mark } from "@/components/brand/mark";
import { SiteBar } from "@/components/brand/site-bar";
import { AiTeamDialogButton } from "@/components/ai-team-dialog";
import { GoogleAuthPill } from "@/components/auth/google-auth-pill";

/** The public pages' frame: header with navigation, main content, footer. */



/**
 * A link to a section of the home page. On the home page it scrolls there on every
 * click; a plain hash link does nothing once the URL already ends in that hash.
 */
export function SectionLink({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const pathname = usePathname();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== "/") return;
    const el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    window.history.replaceState(window.history.state, "", `#${id}`);
  };
  return (
    <Link href={`/#${id}`} onClick={onClick} className={className}>
      {children}
    </Link>
  );
}

export function SiteShell({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="demo-root relative isolate flex min-h-svh flex-1 flex-col font-sans text-charcoal antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-raised focus:px-4 focus:py-2 focus:text-white"
        >
          Skip to content
        </a>
        <SiteBar
          nav={
            <nav aria-label="Primary" className="hidden md:block">
              <ul className="flex items-center gap-7 text-sm font-medium text-slate">
                <li>
                  <SectionLink id="team" className="transition-colors hover:text-charcoal">
                    Your AI agents
                  </SectionLink>
                </li>
                <li>
                  <Link href="/how-it-works" className="transition-colors hover:text-charcoal">
                    How it works
                  </Link>
                </li>
                <li>
                  <Link href="/company" className="transition-colors hover:text-charcoal">
                    Company
                  </Link>
                </li>
                <li>
                  <Link href="/scope-cutter" className="text-sky-300 transition-colors hover:text-sky-200">
                    Scope Cutter
                  </Link>
                </li>
                <li>
                  <Link href="/prd-generator" className="text-violet-300 transition-colors hover:text-violet-200">
                    PRD Generator
                  </Link>
                </li>
              </ul>
            </nav>
          }
        >
          <div className="flex items-center gap-2.5">
            <AiTeamDialogButton />
            <GoogleAuthPill />
            <Link
              href="/intake"
              className="rounded-full bg-white px-4 py-2 text-[12px] caps text-black transition-colors hover:bg-neutral-200 hover:text-black"
            >
              Get started
            </Link>
          </div>
        </SiteBar>
        <main id="main" className="flex-1">
          {children}
        </main>
        <footer className="border-t border-charcoal/[0.07] px-5 py-10">
          <div className="mx-auto flex max-w-[1320px] flex-col items-center justify-between gap-5 text-sm text-quiet sm:flex-row">
            <div className="flex items-center gap-2.5">
              <Mark className="size-6 text-charcoal" />
              <span>AI advises. You decide.</span>
            </div>
            <span>Built for the HETIC AI Agents for Founders Challenge 2026</span>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
