import type { EmbeddedSpa } from "@daemon/build-info";
import type { Context } from "hono";

/**
 * Serve the SPA from files embedded in the compiled binary. A request path maps to
 * a manifest key, so only files the build embedded can be served (no disk access,
 * no path traversal). Unknown non-API paths get `index.html` (client-side routes).
 *
 * `app.ts` puts `compress()` and the immutable `/assets/*` cache header in front of
 * this, exactly like the disk `serveStatic` path.
 */
export function embeddedSpaHandler(spa: EmbeddedSpa) {
  const index = spa["index.html"];
  return (c: Context): Response | Promise<Response> => {
    const path = c.req.path;
    // Unknown API paths are a real 404; everything else is a SPA route.
    if (path.startsWith("/api/")) return c.notFound();
    const key = safeDecode(path.slice(1));
    // Own keys only: `constructor` or `__proto__` must never reach Bun.file.
    if (key && key !== "index.html" && Object.hasOwn(spa, key)) {
      // Bun derives the type from the extension (`.js` → text/javascript;charset=utf-8).
      return new Response(Bun.file(spa[key] as string), {
        headers: { "content-type": Bun.file(key).type },
      });
    }
    // A missing hashed asset (an old tab after an upgrade) is a 404, never index.html
    // under the immutable /assets/* cache header.
    if (!index || path.startsWith("/assets/")) return c.notFound();
    return new Response(Bun.file(index), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        // Always revalidate: it references the hashed asset names, which change per build.
        "Cache-Control": "no-cache",
      },
    });
  };
}

/** `decodeURIComponent` that returns null instead of throwing on a malformed path. */
function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
