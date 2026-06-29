import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The single `.env.local` lives at the monorepo root (see DEVOPS.md), not in
  // apps/web — point Vite there so `VITE_*` vars (gateway URL/token) inline at
  // build. Without this the prod bundle ships an empty token and the assistant
  // 401s, since `bun run build` doesn't forward the root env into Vite's cwd.
  envDir: fileURLToPath(new URL("../..", import.meta.url)),
  resolve: {
    alias: {
      "@web": fileURLToPath(new URL("./src", import.meta.url)),
      "@shared": fileURLToPath(new URL("../../packages/shared/src", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    // The SPA only ever talks to the daemon over relative `/api`. In dev this
    // proxy forwards to the daemon; in prod the daemon serves the SPA so it's
    // same-origin. Either way the client code stays origin-agnostic.
    proxy: {
      "/api": {
        // IPv4 literal, not `localhost`: the daemon binds 127.0.0.1 only, and
        // `localhost` can resolve to IPv6 (::1) first on macOS, which would miss it.
        target: "http://127.0.0.1:3000",
        changeOrigin: true,
      },
    },
  },
});
