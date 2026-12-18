import { useReducedMotion } from "motion/react";
import { usePathname } from "@/lib/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { gpuWebGL, noSubscribe } from "@/lib/scene/webgl";

import { startScene, type SceneHandle } from "./engine";

/**
 * The dot form behind every page. Mounted once in the root layout, so it survives
 * navigation and morphs from one page's form into the next. Decorative: hidden from
 * assistive tech, never in the way of a click, and absent without hardware WebGL.
 */
export function SiteScene() {
  const pathname = usePathname();
  const reduce = useReducedMotion() ?? false;
  // Server and first paint: no canvas. The client decides once it can ask the GPU.
  const gpu = useSyncExternalStore(noSubscribe, gpuWebGL, () => false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<SceneHandle | null>(null);
  const path = useRef(pathname);

  useEffect(() => {
    path.current = pathname;
    scene.current?.go(pathname);
  }, [pathname]);

  useEffect(() => {
    const el = canvas.current;
    if (!gpu || !el) return;
    const handle = startScene(el, reduce);
    scene.current = handle;
    handle?.go(path.current);
    return () => {
      handle?.stop();
      scene.current = null;
    };
  }, [gpu, reduce]);

  if (!gpu) return null;
  return <canvas ref={canvas} aria-hidden className="pointer-events-none fixed inset-0 z-0 h-full w-full" />;
}
