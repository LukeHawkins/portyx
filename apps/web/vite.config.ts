import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const { version } = JSON.parse(readFileSync("./package.json", "utf-8")) as { version: string };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  // The single `.env.local` lives at the monorepo root (see DEVOPS.md), not in
  // apps/web — point Vite there so `VITE_*` vars (e.g. the dev daemon URL) inline
  // at build. The AI token is never a `VITE_*` var: the daemon holds it.
  envDir: fileURLToPath(new URL("../..", import.meta.url)),
  resolve: {
    alias: {
      "@web": fileURLToPath(new URL("./src", import.meta.url)),
      "@shared": fileURLToPath(new URL("../../packages/shared/src", import.meta.url)),
    },
  },
  server: {
    port: 37293,
    // The SPA only ever talks to the daemon over relative `/api`. In dev this
    // proxy forwards to the daemon; in prod the daemon serves the SPA so it's
    // same-origin. Either way the client code stays origin-agnostic.
    proxy: {
      "/api": {
        // IPv4 literal, not `localhost`: the daemon binds 127.0.0.1 only, and
        // `localhost` can resolve to IPv6 (::1) first on macOS, which would miss it.
        target: "http://127.0.0.1:37291",
        changeOrigin: true,
      },
    },
  },
});
