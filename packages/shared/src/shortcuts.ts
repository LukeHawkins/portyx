/**
 * Shortcuts contract. User shortcuts live in the config document (`Shortcut`);
 * this is the runtime view the daemon resolves over them — display name and icon
 * filled in from the auto-fetched title/favicon (cached on the daemon) unless the
 * user set an override. Pushed to the SPA over SSE like the services snapshot;
 * the browser never fetches a remote favicon or launches anything itself.
 */

import type { ShortcutKind } from "./config";

/** One shortcut as the dashboard renders it — raw config plus resolved name/icon. */
export interface ShortcutView {
  id: string;
  kind: ShortcutKind;
  /** URL for `url` shortcuts, or app name/path for `app` shortcuts. */
  target: string;
  category: string;
  pinned: boolean;
  /** Display name: user override → fetched page title → name derived from target. */
  name: string;
  /** Icon URL: user override → daemon-served cached favicon → absent (glyph fallback). */
  iconUrl?: string;
  /** Structured icon: "si:<slug>" or "lucide:<Name>". Takes precedence over iconUrl. */
  icon?: string;
}

/** The resolved shortcuts snapshot — the `/api/shortcuts` body and SSE `shortcuts` payload. */
export interface ShortcutsResponse {
  shortcuts: ShortcutView[];
}
