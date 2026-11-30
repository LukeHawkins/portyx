import type {
  AiStatus,
  AppsResponse,
  BackupStatus,
  ChooseFolderResponse,
  HealthResponse,
  ImportErrorResponse,
  ImportResponse,
  NowPlayingCommand,
  NowPlayingState,
  PortyxConfig,
  RestoreRequest,
  RestoreResponse,
  ServicesResponse,
  SettingsPatch,
  ShortcutKind,
  ShortcutsResponse,
  ThemeState,
  TodosResponse,
  UpdateState,
  WallpaperListResponse,
  WeatherState,
  WidgetsResponse,
} from "@shared";

/** Fetch the list of installed .app bundles on this Mac (for the app picker). */
export async function fetchApps(): Promise<AppsResponse> {
  const res = await fetch("/api/apps");
  if (!res.ok) throw new Error(`Apps fetch failed: ${res.status}`);
  return (await res.json()) as AppsResponse;
}

/**
 * Fetch daemon health. Always uses a relative `/api` path: Vite proxies it to
 * the daemon in dev, and the daemon serves the SPA same-origin in prod.
 */
export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch("/api/health");
  if (!res.ok) throw new Error(`Health check failed: ${res.status}`);
  return (await res.json()) as HealthResponse;
}

/** Fetch the running version and the newest release the daily check found. */
export async function fetchUpdate(): Promise<UpdateState> {
  const res = await fetch("/api/update");
  if (!res.ok) throw new Error(`Update fetch failed: ${res.status}`);
  return (await res.json()) as UpdateState;
}

/** Fetch the full persisted config (settings, services, shortcuts). */
export async function fetchConfig(): Promise<PortyxConfig> {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error(`Config fetch failed: ${res.status}`);
  return (await res.json()) as PortyxConfig;
}

/** Ask the daemon to open the rice folder in Finder (creates it when missing). */
export async function revealThemeFolder(): Promise<void> {
  const res = await fetch("/api/theme/reveal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (!res.ok) return throwApiError(res, "Could not open the folder");
}

/** Fetch the user widgets (manifest, module URL, error) and the widgets folder path. */
export async function fetchWidgets(): Promise<WidgetsResponse> {
  const res = await fetch("/api/widgets");
  if (!res.ok) throw new Error(`Widgets fetch failed: ${res.status}`);
  return (await res.json()) as WidgetsResponse;
}

/** Fetch the user theme file state (path, exists, version, error). */
export async function fetchTheme(): Promise<ThemeState> {
  const res = await fetch("/api/theme");
  if (!res.ok) throw new Error(`Theme fetch failed: ${res.status}`);
  return (await res.json()) as ThemeState;
}

/**
 * Make the held theme from an import or restore the active theme (the current one is kept as a
 * copy by the daemon). The `theme` SSE event and `GET /api/theme` then show the new state.
 */
export async function acceptIncomingTheme(): Promise<void> {
  const res = await fetch("/api/theme/incoming/accept", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (!res.ok) return throwApiError(res, "Could not use the theme");
}

/** Delete the held theme from an import or restore. The active theme does not change. */
export async function discardIncomingTheme(): Promise<void> {
  const res = await fetch("/api/theme/incoming/discard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (!res.ok) return throwApiError(res, "Could not discard the theme");
}

/** Fetch the list of available wallpaper filenames. */
export async function fetchWallpapers(): Promise<WallpaperListResponse> {
  const res = await fetch("/api/wallpapers");
  if (!res.ok) throw new Error(`Wallpaper list failed: ${res.status}`);
  return (await res.json()) as WallpaperListResponse;
}

/** URL the daemon serves a downscaled copy of `name` from. */
export function wallpaperUrl(name: string): string {
  return `/api/wallpapers/${encodeURIComponent(name)}`;
}

/** Fetch the current localhost services snapshot (live up/down + pins). */
export async function fetchServices(): Promise<ServicesResponse> {
  const res = await fetch("/api/services");
  if (!res.ok) throw new Error(`Services fetch failed: ${res.status}`);
  return (await res.json()) as ServicesResponse;
}

/** Parse a daemon `{ error, code }` body into a thrown Error (best effort). */
async function throwApiError(res: Response, fallback: string): Promise<never> {
  const detail = await res
    .json()
    .then((b) => (b as { error?: string }).error)
    .catch(() => undefined);
  throw new Error(detail ?? `${fallback}: ${res.status}`);
}

/** Pin a service by port (optionally named), or update its name if already pinned. */
export async function pinService(port: number, name?: string): Promise<ServicesResponse> {
  const res = await fetch("/api/services", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(name ? { port, name } : { port }),
  });
  if (!res.ok) return throwApiError(res, "Pin failed");
  return (await res.json()) as ServicesResponse;
}

/** Set (or clear, with `null`) a pinned service's name override. */
export async function renameService(port: number, name: string | null): Promise<ServicesResponse> {
  const res = await fetch(`/api/services/${port}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) return throwApiError(res, "Rename failed");
  return (await res.json()) as ServicesResponse;
}

/** Set (or clear, with `null`) a pinned service's display group. */
export async function groupService(port: number, group: string | null): Promise<ServicesResponse> {
  const res = await fetch(`/api/services/${port}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ group }),
  });
  if (!res.ok) return throwApiError(res, "Group failed");
  return (await res.json()) as ServicesResponse;
}

/** Unpin a service by port. */
export async function unpinService(port: number): Promise<ServicesResponse> {
  const res = await fetch(`/api/services/${port}`, { method: "DELETE" });
  if (!res.ok) return throwApiError(res, "Unpin failed");
  return (await res.json()) as ServicesResponse;
}

/** Fetch the resolved shortcuts snapshot (display name + icon, pinned/category). */
export async function fetchShortcuts(): Promise<ShortcutsResponse> {
  const res = await fetch("/api/shortcuts");
  if (!res.ok) throw new Error(`Shortcuts fetch failed: ${res.status}`);
  return (await res.json()) as ShortcutsResponse;
}

/** Fields accepted when adding a shortcut (server assigns the id, resolves name/icon). */
export interface ShortcutCreate {
  kind: ShortcutKind;
  target: string;
  name?: string;
  iconUrl?: string;
  icon?: string;
  category?: string;
  pinned?: boolean;
}

/** Editable shortcut fields; `null` clears a `name`/`iconUrl`/`icon` override. */
export interface ShortcutEdit {
  kind?: ShortcutKind;
  target?: string;
  name?: string | null;
  iconUrl?: string | null;
  icon?: string | null;
  category?: string;
  pinned?: boolean;
}

/** Add a shortcut. */
export async function createShortcut(input: ShortcutCreate): Promise<ShortcutsResponse> {
  const res = await fetch("/api/shortcuts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) return throwApiError(res, "Add shortcut failed");
  return (await res.json()) as ShortcutsResponse;
}

/** Edit a shortcut (name override wins over the fetched title). */
export async function updateShortcut(id: string, patch: ShortcutEdit): Promise<ShortcutsResponse> {
  const res = await fetch(`/api/shortcuts/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) return throwApiError(res, "Edit shortcut failed");
  return (await res.json()) as ShortcutsResponse;
}

/** Reorder shortcuts by sending a full ordered list of IDs. */
export async function reorderShortcuts(ids: string[]): Promise<ShortcutsResponse> {
  const res = await fetch("/api/shortcuts/order", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) return throwApiError(res, "Reorder failed");
  return (await res.json()) as ShortcutsResponse;
}

/** Remove a shortcut by id. */
export async function removeShortcut(id: string): Promise<ShortcutsResponse> {
  const res = await fetch(`/api/shortcuts/${id}`, { method: "DELETE" });
  if (!res.ok) return throwApiError(res, "Remove shortcut failed");
  return (await res.json()) as ShortcutsResponse;
}

/** Launch a shortcut (the daemon runs `open`); resolves on success, throws otherwise. */
export async function launchShortcut(id: string): Promise<void> {
  const res = await fetch(`/api/shortcuts/${id}/launch`, { method: "POST" });
  if (!res.ok) await throwApiError(res, "Launch failed");
}

/** Fetch the current Now Playing snapshot (track or `null`). */
export async function fetchNowPlaying(): Promise<NowPlayingState> {
  const res = await fetch("/api/nowplaying");
  if (!res.ok) throw new Error(`Now Playing fetch failed: ${res.status}`);
  return (await res.json()) as NowPlayingState;
}

/** Issue a transport command (the daemon runs `media-control`); SSE pushes the new state. */
export async function controlNowPlaying(command: NowPlayingCommand): Promise<void> {
  const res = await fetch("/api/nowplaying/control", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ command }),
  });
  if (!res.ok) await throwApiError(res, "Control failed");
}

/** Fetch the current weather snapshot (current conditions + 7-day forecast, or null). */
export async function fetchWeather(): Promise<WeatherState> {
  const res = await fetch("/api/weather");
  if (!res.ok) throw new Error(`Weather fetch failed: ${res.status}`);
  return (await res.json()) as WeatherState;
}

/** Patch the daemon config settings. On success the new config is broadcast over SSE. */
export async function patchConfig(patch: SettingsPatch): Promise<PortyxConfig> {
  const res = await fetch("/api/config", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) return throwApiError(res, "Config patch failed");
  return (await res.json()) as PortyxConfig;
}

/** Ask the daemon to detect location from the machine's IP and save it. */
export async function detectLocation(): Promise<PortyxConfig> {
  const res = await fetch("/api/config/detect-location", { method: "POST" });
  if (!res.ok) return throwApiError(res, "Location detection failed");
  return (await res.json()) as PortyxConfig;
}

/** Fetch the current to-do snapshot (local cache, mirrored to Apple Reminders). */
export async function fetchTodos(): Promise<TodosResponse> {
  const res = await fetch("/api/todos");
  if (!res.ok) throw new Error(`Todos fetch failed: ${res.status}`);
  return (await res.json()) as TodosResponse;
}

/** Add a to-do; the daemon returns the optimistic snapshot and syncs to Reminders in the background. */
export async function createTodo(title: string): Promise<TodosResponse> {
  const res = await fetch("/api/todos", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) return throwApiError(res, "Add to-do failed");
  return (await res.json()) as TodosResponse;
}

/** Edit a to-do — toggle completion and/or rename. */
export async function updateTodo(
  id: string,
  patch: { completed?: boolean; title?: string },
): Promise<TodosResponse> {
  const res = await fetch(`/api/todos/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) return throwApiError(res, "Edit to-do failed");
  return (await res.json()) as TodosResponse;
}

/** Remove a to-do. */
export async function removeTodo(id: string): Promise<TodosResponse> {
  const res = await fetch(`/api/todos/${id}`, { method: "DELETE" });
  if (!res.ok) return throwApiError(res, "Remove to-do failed");
  return (await res.json()) as TodosResponse;
}

/** Thrown when an import or restore is rejected (400). Nothing was written. */
export class ImportError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super("The file is not a valid portyx config");
    this.name = "ImportError";
    this.issues = issues;
  }
}

/** Turn a failed import/restore response into an `ImportError` (400) or a plain Error. */
async function throwImportError(res: Response, fallback: string): Promise<never> {
  if (res.status === 400) {
    const body = (await res.json().catch(() => null)) as ImportErrorResponse | null;
    const issues = body?.details?.issues;
    if (Array.isArray(issues)) throw new ImportError(issues);
  }
  return throwApiError(res, fallback);
}

/** Where the daemon serves the export; it sets `Content-Disposition`, so a plain link downloads it. */
export const CONFIG_EXPORT_URL = "/api/config/export";

/** Replace the whole config with the contents of an export file. Rejects with `ImportError` on 400. */
export async function importConfig(file: File): Promise<ImportResponse> {
  let body: unknown;
  try {
    body = JSON.parse(await file.text());
  } catch {
    throw new ImportError(["The file is not valid JSON"]);
  }
  const res = await fetch("/api/config/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return throwImportError(res, "Import failed");
  return (await res.json()) as ImportResponse;
}

/** Fetch the automatic backup status. */
export async function fetchBackupStatus(): Promise<BackupStatus> {
  const res = await fetch("/api/config/backup");
  if (!res.ok) throw new Error(`Backup status failed: ${res.status}`);
  return (await res.json()) as BackupStatus;
}

/** Restore the exact backup file the notice showed. Rejects with `ImportError` on 400. */
export async function restoreConfig(file: string): Promise<RestoreResponse> {
  const body: RestoreRequest = { file };
  const res = await fetch("/api/config/restore", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return throwImportError(res, "Restore failed");
  return (await res.json()) as RestoreResponse;
}

/** Show the native macOS folder dialog via the daemon. `path` is null when cancelled. */
export async function chooseFolder(): Promise<ChooseFolderResponse> {
  const res = await fetch("/api/system/choose-folder", { method: "POST" });
  if (!res.ok) return throwApiError(res, "Could not open the folder dialog");
  return (await res.json()) as ChooseFolderResponse;
}

/** Fetch whether the daemon holds an AI token. The token itself is never returned. */
export async function fetchAiStatus(): Promise<AiStatus> {
  const res = await fetch("/api/ai/status");
  if (!res.ok) throw new Error(`AI status failed: ${res.status}`);
  return (await res.json()) as AiStatus;
}

/** Store (`string`) or remove (`null`) the AI token on the daemon. Write-only. */
export async function putAiToken(token: string | null): Promise<void> {
  const res = await fetch("/api/ai/token", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) return throwApiError(res, "AI token update failed");
}
