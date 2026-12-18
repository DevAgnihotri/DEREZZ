import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { AiRoutingBoard, useAiRoutes } from "@/components/ai-routing-board";
import { Icon } from "@/components/demo/ui";
import type { AiCatalog } from "@/lib/ai-routing";
import { getAiCatalog } from "@/lib/strategic-context/api-client";

export function AiTeamDialogButton() {
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<AiCatalog | null>(null);
  const { routes, setRoute, applyPreset } = useAiRoutes(catalog);

  useEffect(() => {
    if (!open) return;
    void getAiCatalog().then((res) => {
      if (res.ok) setCatalog(res.data);
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-white/15"
      >
        <Icon name="users" className="size-3.5" />
        AI Team
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="AI Team Routing"
              className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-black/80 p-4 pt-14 backdrop-blur-md"
              onClick={() => setOpen(false)}
            >
              <div
                className="relative w-full max-w-4xl rounded-[32px] bg-[#0b0d14] ring-1 ring-white/15 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                {catalog ? (
                  <AiRoutingBoard
                    catalog={catalog}
                    routes={routes}
                    onRouteChange={setRoute}
                    onPreset={applyPreset}
                    onClose={() => setOpen(false)}
                  />
                ) : (
                  <div className="flex items-center justify-between p-8 text-sm text-white/60">
                    <span>Loading AI Team...</span>
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      aria-label="Close AI Team dialog"
                      className="inline-flex size-8 items-center justify-center rounded-full bg-white/10 text-base text-white/80 hover:bg-white/20 hover:text-white"
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
