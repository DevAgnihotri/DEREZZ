import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv, type ProxyOptions } from "vite";

function securityHeaders(development: boolean) {
  return {
    "Content-Security-Policy": [
      "default-src 'self'",
      `script-src 'self'${development ? " 'unsafe-inline' 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' blob: data: https://*.googleusercontent.com",
      "font-src 'self'",
      "connect-src 'self' ws: wss: https://*.supabase.co wss://*.supabase.co https://accounts.google.com",
      "frame-src 'none'",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const target = env.API_PROXY_TARGET || env.VITE_API_BASE_URL || "http://127.0.0.1:8000";
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    server: { headers: securityHeaders(true), proxy: proxy(target) },
    preview: { headers: securityHeaders(false), proxy: proxy(target) },
  };
});

function proxy(target: string): Record<string, ProxyOptions> {
  return Object.fromEntries(
    ["/health", "/ai", "/strategic-contexts"].map((path) => [
      path,
      { target, changeOrigin: true },
    ]),
  );
}
