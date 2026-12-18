import { useEffect, useRef } from "react";

interface BloomPrism3DProps {
  active?: boolean;
  accent?: "sky" | "emerald" | "violet";
  className?: string;
}

const ACCENT_RGB: Record<NonNullable<BloomPrism3DProps["accent"]>, [number, number, number]> = {
  sky: [56, 189, 248],
  emerald: [52, 211, 153],
  violet: [167, 139, 250],
};

export function BloomPrism3D({
  active = false,
  accent = "sky",
  className = "",
}: BloomPrism3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let mouseX = 0;
    let mouseY = 0;

    // Octahedron + outer icosahedron-style vertices
    const phi = (1 + Math.sqrt(5)) / 2;
    const rawVerts: [number, number, number][] = [
      [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
      [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
      [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
    ];
    const verts = rawVerts.map(([x, y, z]) => {
      const len = Math.hypot(x, y, z);
      return [x / len, y / len, z / len] as [number, number, number];
    });

    const edges: [number, number][] = [];
    for (let i = 0; i < verts.length; i++) {
      for (let j = i + 1; j < verts.length; j++) {
        const d = Math.hypot(
          verts[i][0] - verts[j][0],
          verts[i][1] - verts[j][1],
          verts[i][2] - verts[j][2],
        );
        if (d < 1.15) edges.push([i, j]);
      }
    }

    const particles = Array.from({ length: 42 }, (_, idx) => ({
      angle: (idx / 42) * Math.PI * 2,
      radius: 1.15 + (idx % 5) * 0.14,
      speed: 0.004 + (idx % 3) * 0.002,
      yOff: ((idx % 7) - 3) * 0.18,
    }));

    const onMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mouseX = ((e.clientX - rect.left) / rect.width - 0.5) * 0.8;
      mouseY = ((e.clientY - rect.top) / rect.height - 0.5) * 0.8;
    };
    window.addEventListener("mousemove", onMove, { passive: true });

    let t = 0;
    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const isStreaming = activeRef.current;
      t += isStreaming ? 0.025 : 0.008;

      const [r, g, b] = ACCENT_RGB[accent];
      const cx = w / 2;
      const cy = h / 2;
      const scale = Math.min(w, h) * 0.31;

      // Ambient bloom glow
      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, scale * (isStreaming ? 1.55 : 1.25));
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${isStreaming ? 0.32 : 0.16})`);
      grad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, ${isStreaming ? 0.1 : 0.04})`);
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const ax = t * 0.7 + mouseY;
      const ay = t + mouseX;
      const cosX = Math.cos(ax);
      const sinX = Math.sin(ax);
      const cosY = Math.cos(ay);
      const sinY = Math.sin(ay);

      const project = ([x, y, z]: [number, number, number]) => {
        const y1 = y * cosX - z * sinX;
        const z1 = y * sinX + z * cosX;
        const x2 = x * cosY + z1 * sinY;
        const z2 = -x * sinY + z1 * cosY;
        const persp = 2.6 / (2.6 - z2);
        return {
          x: cx + x2 * scale * persp,
          y: cy + y1 * scale * persp,
          z: z2,
        };
      };

      const projected = verts.map(project);

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.shadowColor = `rgba(${r}, ${g}, ${b}, 0.9)`;
      ctx.shadowBlur = isStreaming ? 22 : 12;

      for (const [i, j] of edges) {
        const p1 = projected[i];
        const p2 = projected[j];
        const alpha = Math.max(0.2, Math.min(0.95, (p1.z + p2.z + 2) * 0.25));
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
        ctx.lineWidth = isStreaming ? 1.6 : 1.1;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }

      for (const p of projected) {
        ctx.fillStyle = `rgba(255, 255, 255, ${isStreaming ? 0.95 : 0.75})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, isStreaming ? 2.6 : 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Orbiting bloom particles
      for (const pt of particles) {
        pt.angle += pt.speed * (isStreaming ? 2.4 : 1);
        const px = Math.cos(pt.angle) * pt.radius;
        const pz = Math.sin(pt.angle) * pt.radius;
        const proj = project([px, pt.yOff, pz]);
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${isStreaming ? 0.75 : 0.4})`;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, isStreaming ? 1.8 : 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      raf = window.requestAnimationFrame(render);
    };

    raf = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("mousemove", onMove);
    };
  }, [accent]);

  return <canvas ref={canvasRef} className={`h-full w-full ${className}`} aria-hidden="true" />;
}
