import { LayoutGroup, motion, MotionConfig } from "motion/react";
import Link from "@/components/router-link";
import { usePathname, useRouter } from "@/lib/navigation";
import type { ReactNode } from "react";

import { Mark } from "@/components/brand/mark";

import { useDemo } from "./demo-state";
import { DemoLabel, Icon } from "./ui";

export const SCREENS = [
  { href: "/demo/dashboard", label: "Dashboard" },
  { href: "/demo/evaluate", label: "Evaluate" },
  { href: "/demo/review", label: "Review" },
  { href: "/demo/outcome", label: "Outcome" },
] as const;

export function Wordmark() {
  return (
    <span className="text-[14px] font-extrabold uppercase tracking-[0.06em] text-charcoal">
      DE-<span className="line-through decoration-cut decoration-[2.5px]">REZZ</span>
    </span>
  );
}

function JourneyNav({ pathname }: { pathname: string }) {
  const current = SCREENS.findIndex((s) => s.href === pathname);
  return (
    <nav aria-label="Prototype screens" className="min-w-0">
      <LayoutGroup>
        <ol className="flex items-center gap-0.5 rounded-full bg-shell p-1">
          {SCREENS.map((screen, i) => {
            const active = current === i;
            return (
              <li key={screen.href} className="relative">
                {active ? (
                  <motion.span
                    layoutId="journey-pill"
                    className="absolute inset-0 rounded-full bg-surface shadow-[0_2px_10px_-2px_rgba(23,25,35,0.18)] ring-1 ring-charcoal/5"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  />
                ) : null}
                <Link
                  href={screen.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3.5 ${
                    active ? "text-charcoal" : "text-quiet hover:text-charcoal"
                  }`}
                >
                  <span className="font-mono text-[10px] opacity-60">{i + 1}</span>
                  <span className={active ? "" : "hidden md:inline"}>{screen.label}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </LayoutGroup>
    </nav>
  );
}

export function DemoFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { reset } = useDemo();
  const landing = pathname === "/demo";

  return (
    <MotionConfig reducedMotion="user">
      <div className="demo-root relative isolate flex min-h-svh flex-1 flex-col font-sans text-charcoal antialiased">
        <a
          href="#demo-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-raised focus:px-4 focus:py-2 focus:text-white"
        >
          Skip to content
        </a>

        <header className="fixed inset-x-0 top-0 z-40 px-3 pt-3 sm:px-5">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 rounded-full border border-charcoal/[0.07] bg-surface/75 pl-3 pr-2 shadow-[0_12px_40px_-20px_rgba(23,25,35,0.35)] backdrop-blur-xl sm:gap-4 sm:pl-4">
            <Link href="/demo" className="flex shrink-0 items-center gap-2" aria-label="DEREZZ prototype home">
              <Mark className="size-7 text-charcoal" />
              <span className="hidden sm:inline">
                <Wordmark />
              </span>
            </Link>

            {landing ? (
              <nav aria-label="On this page" className="hidden items-center gap-7 text-sm text-slate md:flex">
                <a href="#problem" className="transition-colors hover:text-charcoal">
                  The problem
                </a>
                <a href="#reasoning" className="transition-colors hover:text-charcoal">
                  The reasoning
                </a>
                <a href="#your-call" className="transition-colors hover:text-charcoal">
                  Your call
                </a>
              </nav>
            ) : (
              <JourneyNav pathname={pathname} />
            )}

            <div className="flex shrink-0 items-center gap-1.5">
              <span className="hidden lg:block">
                <DemoLabel>Demo · scripted</DemoLabel>
              </span>
              {landing ? (
                <Link
                  href="/demo/dashboard"
                  className="rounded-full bg-white px-4 py-2 text-[12px] caps text-black transition-colors hover:bg-neutral-200 hover:text-black"
                >
                  Open prototype
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    reset();
                    router.push("/demo/dashboard");
                  }}
                  className="grid size-9 place-items-center rounded-full text-quiet transition-colors hover:bg-shell hover:text-charcoal"
                  aria-label="Restart demo"
                  title="Restart demo"
                >
                  <Icon name="reset" />
                </button>
              )}
            </div>
          </div>
        </header>

        <main id="demo-main" className="relative flex flex-1 flex-col">
          {children}
        </main>
      </div>
    </MotionConfig>
  );
}
