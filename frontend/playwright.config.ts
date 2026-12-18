import { defineConfig, devices } from "@playwright/test";
import { API_PORT, API_URL, CLOSED_PORT, WEB_NO_API_PORT, WEB_NO_API_URL, WEB_PORT, WEB_URL } from "./e2e/env";
const VITE = "node node_modules/vite/bin/vite.js";
const API_PYTHON = process.platform === "win32" ? ".venv\\Scripts\\python" : ".venv/bin/python";
const shutdown = { signal: "SIGTERM" as const, timeout: 5_000 };
export default defineConfig({
  testDir:"./e2e", globalSetup:"./e2e/global-setup.ts", fullyParallel:true, workers:2, retries:0, forbidOnly:Boolean(process.env.CI), timeout:30_000, expect:{timeout:10_000}, reporter:process.env.CI?[["github"],["list"]]:"list",
  use:{baseURL:WEB_URL,trace:"off",screenshot:"off",video:"off"}, projects:[{name:"chromium",use:{...devices["Desktop Chrome"]}}],
  webServer:[
    {name:"api",cwd:"../backend",command:`${API_PYTHON} manage.py runserver 127.0.0.1:${API_PORT} --noreload`,url:`${API_URL}/health`,env:{OPENAI_API_KEY:"",GROQ_API_KEY:"",GEMINI_API_KEY:"",OPENROUTER_API_KEY:"",OPENROUTER_MODELS:"",CLOUDFLARE_API_TOKEN:"",CLOUDFLARE_ACCOUNT_ID:"",CLOUDFLARE_MODELS:"",AI_PROVIDER:"",AI_MODEL:""},reuseExistingServer:false,timeout:30_000,gracefulShutdown:shutdown},
    {name:"web",command:`${VITE} build --outDir dist-e2e && ${VITE} preview --bypass-lock --outDir dist-e2e --host 127.0.0.1 --port ${WEB_PORT}`,env:{API_PROXY_TARGET:API_URL},url:`${WEB_URL}/intake`,reuseExistingServer:false,timeout:60_000,gracefulShutdown:shutdown},
    {name:"web-no-api",command:`${VITE} build --outDir dist-e2e-no-api && ${VITE} preview --bypass-lock --outDir dist-e2e-no-api --host 127.0.0.1 --port ${WEB_NO_API_PORT}`,env:{VITE_API_BASE_URL:`http://127.0.0.1:${CLOSED_PORT}`},url:`${WEB_NO_API_URL}/intake`,reuseExistingServer:false,timeout:60_000,gracefulShutdown:shutdown}
  ]
});
