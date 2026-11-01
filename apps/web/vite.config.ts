import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const { version } = JSON.parse(readFileSync("./package.json", "utf-8")) as { version: string };

/**
 * Add the user theme link as the LAST tag in `<head>`. Vite injects the built app CSS link
 * at the end of head, so a link written in index.html would load before it and lose. The
 * `post` order runs after that injection. Same specificity, later source wins.
 */
function userThemeLink(): Plugin {
  return {
    name: "portyx-user-theme-link",
    transformIndexHtml: {
      order: "post",
      handler: () => [
        {
          tag: "link",
          attrs: { id: "portyx-user-theme", rel: "stylesheet", href: "/api/theme.css" },
          injectTo: "head",
        },
      ],
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), userThemeLink()],
  define: { __APP_VERSION__: JSON.stringify(version) },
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
      // Proxy LLM gateway requests same-origin so the browser never crosses ports
      // (cross-origin fetch to :8787 would need CORS, which claude-code-proxy lacks).
      "/v1": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
});
