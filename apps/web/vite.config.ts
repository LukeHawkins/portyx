import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build, defineConfig, type Plugin } from "vite";
import { widgetRuntimeConfig } from "./vite.widget-runtime";

// The release build (ops/build-binary.ts) passes PORTYX_VERSION so the UI matches `portyx version`.
const { version: packageVersion } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf-8"),
) as {
  version: string;
};
const version = process.env.PORTYX_VERSION || packageVersion;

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

/**
 * After the SPA is written, build the widget runtime into the same `dist` (see
 * `vite.widget-runtime.ts`): one self-contained script the daemon serves to widget frames. It runs
 * BEFORE `precompress`, so the runtime gets its `.br` and `.gz` too, and `bun run build:binary`
 * embeds it with the rest of `dist`.
 */
function widgetRuntime(): Plugin {
  let outDir = "";
  return {
    name: "portyx-widget-runtime",
    apply: "build",
    configResolved: (config) => {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      order: "pre",
      async handler() {
        await build(widgetRuntimeConfig(outDir));
      },
    },
  };
}

/** File types worth precompressing. Images and fonts are already compressed. */
const COMPRESSIBLE = /\.(html|js|css|svg|json|map|txt|webmanifest)$/;

/**
 * After a build, write a `.br` and a `.gz` next to every text file in `dist`. The daemon
 * serves them by `Accept-Encoding` (disk and embedded SPA), so nothing compresses per request.
 */
function precompress(): Plugin {
  let outDir = "";
  return {
    name: "portyx-precompress",
    apply: "build",
    configResolved: (config) => {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      order: "post",
      handler() {
        const entries = readdirSync(outDir, { recursive: true, withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile() || !COMPRESSIBLE.test(entry.name)) continue;
          const file = join(entry.parentPath, entry.name);
          const data = readFileSync(file);
          writeFileSync(
            `${file}.br`,
            brotliCompressSync(data, {
              params: {
                [constants.BROTLI_PARAM_QUALITY]: 11,
                [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
              },
            }),
          );
          writeFileSync(`${file}.gz`, gzipSync(data, { level: 9 }));
        }
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), userThemeLink(), widgetRuntime(), precompress()],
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
      // Widget frames (`/widgets/<id>/frame`) and the runtime (`/widgets/runtime.js`) come from the
      // daemon too. The runtime is read from this app's `dist`: run `bun run build` once for it.
      // `changeOrigin` stays off here: the daemon builds the frame CSP from the request Host, and
      // the frame must load the runtime from the Vite origin the browser used, not the daemon's.
      "/widgets": {
        target: "http://127.0.0.1:37291",
        changeOrigin: false,
      },
    },
  },
});
