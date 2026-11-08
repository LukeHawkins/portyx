import { fileURLToPath, URL } from "node:url";
import type { InlineConfig } from "vite";
import { WIDGET_RUNTIME_ASSET } from "../../packages/shared/src/widgets";

/**
 * The build of the widget runtime (`src/widgets/runtime.tsx`): ONE classic script at the dist root,
 * named WIDGET_RUNTIME_ASSET (a stable name, no hash). The daemon serves it once, cached, and every
 * sandboxed widget frame loads it by URL. So it must be self-contained: an IIFE with no imports and
 * no code splitting.
 *
 * "react" and "react/jsx-runtime" map to preact/compat here, so the kit (written against React types)
 * ships on a library of a few KB. The dashboard page itself stays on React: this alias applies to this
 * build only. Widgets keep `import { useState } from "react"`: the daemon compiler maps it to the kit.
 */
export function widgetRuntimeConfig(outDir: string): InlineConfig {
  const src = (path: string) => fileURLToPath(new URL(path, import.meta.url));
  return {
    configFile: false,
    logLevel: "warn",
    // Always the production build, also when a test (NODE_ENV=test) builds it: no dev JSX, no dev checks.
    mode: "production",
    oxc: { jsx: { runtime: "automatic", development: false } },
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
    },
    resolve: {
      alias: [
        { find: /^react$/, replacement: "preact/compat" },
        { find: /^react\/jsx-runtime$/, replacement: "preact/jsx-runtime" },
        { find: /^react-dom\/client$/, replacement: "preact/compat/client" },
        { find: /^react-dom$/, replacement: "preact/compat" },
        { find: /^@shared\/(.*)$/, replacement: `${src("../../packages/shared/src")}/$1` },
      ],
    },
    build: {
      outDir,
      // The SPA build wrote its files first: this build only adds one.
      emptyOutDir: false,
      copyPublicDir: false,
      minify: true,
      sourcemap: false,
      target: "es2022",
      lib: {
        entry: src("./src/widgets/runtime.tsx"),
        name: "PortyxWidgetRuntime",
        formats: ["iife"],
        fileName: () => WIDGET_RUNTIME_ASSET,
      },
    },
  };
}
