import { ViewTransition } from "react";
import { createRoot } from "react-dom/client";
import { useEffect, useLayoutEffect } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";

import "@fontsource-variable/inter";
import "@fontsource-variable/geist";
import "@/app/globals.css";
import { SiteScene } from "@/components/scene/site-scene";
import HomePage from "@/app/page";
import HowItWorks from "@/app/how-it-works/page";
import IntakeLayout from "@/app/intake/layout";
import IntakePage from "@/app/intake/page";
import ContextPage from "@/app/intake/[contextId]/page";
import CapacityPage from "@/app/intake/[contextId]/capacity/page";
import ReviewLayout from "@/app/review/layout";
import ReviewPage from "@/app/review/[contextId]/page";
import WeekLayout from "@/app/week/layout";
import WeekPage from "@/app/week/[contextId]/page";
import DemoLayout from "@/app/demo/layout";
import DemoHome from "@/app/demo/page";
import DemoDashboard from "@/app/demo/dashboard/page";
import DemoEvaluate from "@/app/demo/evaluate/page";
import DemoReview from "@/app/demo/review/page";
import DemoOutcome from "@/app/demo/outcome/page";
import ContextNotFound from "@/app/intake/[contextId]/not-found";
import { AuthProvider } from "@/components/auth/auth-context";
import { RequireAuth } from "@/components/auth/require-auth";
import ScopeCutterPage from "@/app/scope-cutter/page";
import PrdGeneratorPage from "@/app/prd-generator/page";
import CompanyDashboardPage from "@/app/company/page";

function ScrollOnNavigation() {
  const { pathname, hash } = useLocation();

  useLayoutEffect(() => {
    window.history.scrollRestoration = "manual";
    const root = document.documentElement;
    const previousBehavior = root.style.scrollBehavior;
    root.style.scrollBehavior = "auto";

    if (hash) {
      // The destination mounts in the same React commit. Wait one frame so a section
      // on the new page exists before asking the browser to reveal it.
      const frame = window.requestAnimationFrame(() => {
        document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
        root.style.scrollBehavior = previousBehavior;
      });
      return () => {
        window.cancelAnimationFrame(frame);
        root.style.scrollBehavior = previousBehavior;
      };
    }

    // Assigning scrollTop avoids the global `scroll-smooth` class animating from the
    // previous page's bottom after a route change.
    root.scrollTop = 0;
    document.body.scrollTop = 0;
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo(0, 0);
      root.style.scrollBehavior = previousBehavior;
    });
    return () => {
      window.cancelAnimationFrame(frame);
      root.style.scrollBehavior = previousBehavior;
    };
  }, [pathname, hash]);

  return null;
}

function RouteMetadata() {
  const { pathname } = useLocation();
  useEffect(() => {
    const title = pathname === "/" ? "DEREZZ: decide what not to build"
      : pathname === "/how-it-works" ? "How it works · DEREZZ"
      : pathname.startsWith("/intake/") ? "Review your strategic context · DEREZZ"
      : pathname === "/intake" ? "Set up your company · DEREZZ"
      : pathname.startsWith("/review/") ? "AI review · DEREZZ"
      : pathname.startsWith("/week/") ? "Monday Sort · DEREZZ"
      : pathname === "/scope-cutter" ? "The Scope Cutter · DEREZZ"
      : pathname === "/prd-generator" ? "Instant PRD Generator · DEREZZ"
      : pathname === "/company" ? "Company Dashboard · DEREZZ"
      : pathname.startsWith("/demo") ? "DEREZZ prototype"
      : "Page not found · DEREZZ";
    document.title = title;
    const privateRoute = /^\/(intake\/[^/]+|review\/|week\/|demo)/.test(pathname);
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) { robots = document.createElement("meta"); robots.name = "robots"; document.head.append(robots); }
    robots.content = privateRoute ? "noindex, nofollow" : "index, follow";
  }, [pathname]);
  return null;
}

function App() {
  return <>
    <ScrollOnNavigation />
    <RouteMetadata />
    <SiteScene />
    <ViewTransition update="page" default="none">
      <div className="relative z-10 flex min-h-full flex-1 flex-col">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/how-it-works" element={<HowItWorks />} />
          <Route path="/intake" element={<RequireAuth><IntakeLayout /></RequireAuth>}>
            <Route index element={<IntakePage />} />
            <Route path=":contextId" element={<ContextPage />} />
            <Route path=":contextId/capacity" element={<CapacityPage />} />
          </Route>
          <Route path="/review" element={<RequireAuth><ReviewLayout /></RequireAuth>}><Route path=":contextId" element={<ReviewPage />} /></Route>
          <Route path="/week" element={<RequireAuth><WeekLayout /></RequireAuth>}><Route path=":contextId" element={<WeekPage />} /></Route>
          <Route path="/scope-cutter" element={<RequireAuth><ScopeCutterPage /></RequireAuth>} />
          <Route path="/prd-generator" element={<RequireAuth><PrdGeneratorPage /></RequireAuth>} />
          <Route path="/company" element={<RequireAuth><CompanyDashboardPage /></RequireAuth>} />
          <Route path="/demo" element={<DemoLayout />}>
            <Route index element={<DemoHome />} />
            <Route path="dashboard" element={<DemoDashboard />} />
            <Route path="evaluate" element={<DemoEvaluate />} />
            <Route path="review" element={<DemoReview />} />
            <Route path="outcome" element={<DemoOutcome />} />
          </Route>
          <Route path="*" element={<ContextNotFound />} />
        </Routes>
      </div>
    </ViewTransition>
  </>;
}

createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <AuthProvider>
      <App />
    </AuthProvider>
  </BrowserRouter>,
);
