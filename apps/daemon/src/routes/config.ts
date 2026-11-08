import { ValidationError, validateSettingsPatch } from "@daemon/routes/config-validation";
import type { BackupService, ConfigStore, EventBus } from "@daemon/services";
import { detectLocationByIp } from "@daemon/services";
import type { AiTokenStore } from "@daemon/services/ai-token-store";
import { DISABLED_WIDGETS_MAX, probeWritableDir } from "@daemon/services/config-store";
import { createMutex } from "@daemon/services/mutex";
import {
  bundleWidgetIds,
  CONFIG_DOCUMENT_MAX_BYTES,
  collectRiceBundle,
  type RiceWriteResult,
  riceWriteIssues,
  widgetFolderIds,
  writeRiceBundle,
} from "@daemon/services/rice-bundle";
import {
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  type ConfigExport,
  type ImportErrorResponse,
  type PortyxConfig,
  type RestoreNote,
  type RestoreRequest,
  type RestoreResponse,
  type RiceBundle,
  WIDGET_ID_PATTERN,
} from "@shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  validateConfigExport,
  validateLiveConfig,
  validateRestoredGateway,
} from "./config-import-validation";

/** Import bodies above this are refused (a real config is a few KB; the rest is room for the rice bundle). */
const IMPORT_MAX_BYTES = CONFIG_DOCUMENT_MAX_BYTES;

/**
 * The switched-off list after an import or restore: this Mac's list, the file's list and the
 * arriving ids together. No id from this Mac's own list is ever dropped here, so a widget that
 * was off stays off, also when the rice folder cannot be read (`onDisk` is null). Only an id that
 * came from the file is checked: it stays when a widget folder with that id is on this Mac or
 * arriving, and it is dropped otherwise. The widget scan loads only the first `WIDGETS_MAX`
 * folders, but the other folders load later when an earlier folder goes, so no id of a folder
 * on disk is cut by `WIDGETS_MAX`. The list is capped at `DISABLED_WIDGETS_MAX`. When it is
 * longer, the ids of folders on disk or arriving go first and the stale ids go last.
 */
function mergeDisabledWidgets(
  current: readonly string[],
  file: readonly string[],
  arriving: readonly string[],
  onDisk: readonly string[] | null,
): string[] {
  const exists = new Set([...(onDisk ?? []), ...arriving]);
  const wanted = [...new Set([...current, ...file.filter((id) => exists.has(id)), ...arriving])];
  const real = wanted.filter((id) => exists.has(id));
  const stale = wanted.filter((id) => !exists.has(id));
  return [...real, ...stale].slice(0, DISABLED_WIDGETS_MAX);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** What a replace did: the new config, the ids of widgets that arrived (now off), and a rice write failure. */
interface Applied {
  config: PortyxConfig;
  widgetsOff: string[];
  riceWriteFailed: boolean;
  /** The files the bundle replaced and the theme it held (empty when there was no bundle). */
  riceWritten: RiceWriteResult | null;
}

/**
 * `/api/config` — read the whole config (GET), patch settings (PATCH), and
 * export / import / backup / restore the whole document. Input is validated at this
 * edge; on success the new config is broadcast over the event bus so every open tab
 * converges. `afterReplace` re-scans services and shortcuts after a wholesale
 * replace (import / restore), the same refresh their own CRUD routes trigger.

 * Cross-site and DNS-rebinding protection is the global request guard, not this file.
 *
 * `riceDir` is the user's rice folder. Export reads `theme.css` and the widget files from it. An
 * import or restore writes the files of its `rice` bundle into it, and every widget in the bundle
 * starts switched off (`settings.disabledWidgets`): a widget is code, and a backup folder can be
 * shared or synced. A widget that was off stays off: the lists are joined, never replaced. A local
 * rice file that the bundle replaces is copied to `<rice>/.replaced/<timestamp>/` first, and the
 * bundle's `theme.css` is held as `theme.incoming.css` until the user accepts it.
 */
export function configRoutes(
  store: ConfigStore,
  bus: EventBus,
  backup: BackupService,
  afterReplace: () => Promise<void>,
  wallpaperNames: () => Promise<string[]>,
  aiToken: AiTokenStore,
  riceDir: string,
): Hono {
  // Two imports never write the rice folder at the same time.
  const riceLock = createMutex();
  // Outside edits of config.json (live and at start) follow the import rules.
  store.setExternalValidator(validateLiveConfig);

  /**
   * Replace the whole document through the store mutex and tell every tab. The backup
   * and wallpapers folders and the AI gateway stay this Mac's own (`backupDir`, `wallpapersDir`
   * and `gateway` are never taken from a file, so a file cannot repoint the AI token; `wallpaper` survives only if it exists in this Mac's folder). The one exception
   * is `gateway` on a restore, and only a loopback or empty one (see `validateRestoredGateway`): the caller passes it. `onlyIfFresh`
   * makes the freshness check and the write one atomic step. Resolves to `null` when
   * refused.
   *
   * The rice bundle (if any) is written AFTER the config. The config already lists every arriving
   * widget as off, so no new code is ever on disk while its widget is enabled.
   */
  async function applyReplace(
    incoming: PortyxConfig,
    onlyIfFresh: boolean,
    restoredGateway: PortyxConfig["settings"]["gateway"] | null = null,
    rice: RiceBundle | null = null,
  ): Promise<Applied | null> {
    const arriving = bundleWidgetIds(rice);
    // Widgets on this Mac, read before the replace so a switched-off widget never turns on.
    const onDisk = await widgetFolderIds(riceDir);
    // Back up the state just before it is replaced (no-op when backup is off or fresh).
    await backup.flush();
    // A wallpaper filename only means something inside this Mac's folder: keep the file's
    // only if that folder has it. Listed before the write, with the store's own listing.
    const names = incoming.settings.wallpaper ? await wallpaperNames().catch(() => []) : [];
    const wallpaper =
      incoming.settings.wallpaper && names.includes(incoming.settings.wallpaper)
        ? incoming.settings.wallpaper
        : null;
    const next = await store.replaceWith((current) => {
      if (onlyIfFresh && (current.shortcuts.length > 0 || current.services.length > 0)) return null;
      return {
        ...incoming,
        settings: {
          ...incoming.settings,
          backupDir: current.settings.backupDir,
          wallpapersDir: current.settings.wallpapersDir,
          gateway: restoredGateway ?? current.settings.gateway,
          wallpaper,
          disabledWidgets: mergeDisabledWidgets(
            current.settings.disabledWidgets ?? [],
            incoming.settings.disabledWidgets ?? [],
            arriving,
            onDisk,
          ),
        },
      };
    });
    if (next === null) return null;
    bus.publish({ type: "config", data: next });
    let riceWriteFailed = false;
    let riceWritten: RiceWriteResult | null = null;
    if (rice && rice.files.length > 0) {
      riceWritten = await riceLock(() => writeRiceBundle(riceDir, rice)).catch(() => {
        riceWriteFailed = true;
        return null;
      });
    }
    // Monitor refresh failures (network, disk) must not turn a done write into a 500.
    await afterReplace().catch(() => {});
    return { config: next, widgetsOff: arriving, riceWriteFailed, riceWritten };
  }

  /** Refuse a bundle that would write through a link on this Mac. Nothing has been changed yet. */
  async function riceBlocked(rice: RiceBundle | null | undefined): Promise<string[]> {
    return rice ? riceWriteIssues(riceDir, rice) : [];
  }

  const riceWriteError = {
    error:
      "the rice files could not be written; the config was applied and the widgets from the file are switched off",
    code: "rice_write_failed",
  } as const;

  /**
   * The answer body: the config, plus `restoreNotes`, `widgetsOff`, `replacedFiles` and
   * `replacedDir`, `themeIncoming` only when they apply.
   */
  function answer(applied: Applied, notes: RestoreNote[]): RestoreResponse {
    const written = applied.riceWritten;
    const replaced = written && written.replaced.length > 0 ? written : null;
    const all: RestoreNote[] = [
      ...notes,
      ...(applied.widgetsOff.length > 0 ? (["widgets_off"] as const) : []),
      ...(replaced ? (["rice_files_replaced"] as const) : []),
      ...(written?.themeIncoming ? (["theme_incoming"] as const) : []),
    ];
    return {
      ...applied.config,
      ...(all.length > 0 ? { restoreNotes: all } : {}),
      ...(applied.widgetsOff.length > 0 ? { widgetsOff: applied.widgetsOff } : {}),
      ...(replaced?.replacedDir
        ? { replacedFiles: replaced.replaced, replacedDir: replaced.replacedDir }
        : {}),
      ...(written?.themeIncoming ? { themeIncoming: true } : {}),
    };
  }

  const invalid = (issues: string[]): ImportErrorResponse => ({
    error: "config file is invalid",
    code: "invalid_config",
    details: { issues },
  });

  return new Hono()
    .get("/", async (c) => c.json(await store.read()))
    .get("/export", async (c) => {
      const body: ConfigExport = {
        format: CONFIG_EXPORT_FORMAT,
        version: CONFIG_EXPORT_VERSION,
        exportedAt: new Date().toISOString(),
        config: await store.read(),
        rice: await collectRiceBundle(riceDir),
      };
      c.header(
        "Content-Disposition",
        `attachment; filename="portyx-config-${body.exportedAt.slice(0, 10)}.json"`,
      );
      return c.json(body);
    })
    .post(
      "/import",
      bodyLimit({
        maxSize: IMPORT_MAX_BYTES,
        onError: (c) =>
          c.json({ error: "import body is larger than 16 MB", code: "payload_too_large" }, 413),
      }),
      async (c) => {
        let doc: unknown;
        try {
          doc = await c.req.json();
        } catch {
          return c.json(invalid(["request body must be valid JSON"]), 400);
        }
        const result = validateConfigExport(doc);
        if (!result.ok) {
          return c.json(invalid(result.issues), 400);
        }
        const blocked = await riceBlocked(result.rice);
        if (blocked.length > 0) return c.json(invalid(blocked), 400);
        const applied = await applyReplace(result.config, false, null, result.rice ?? null);
        if (applied === null)
          return c.json({ error: "import failed", code: "internal_error" }, 500);
        if (applied.riceWriteFailed) return c.json(riceWriteError, 500);
        return c.json(answer(applied, []));
      },
    )
    .get("/backup", async (c) => c.json(await backup.status()))
    .post("/restore", async (c) => {
      let request: unknown;
      try {
        request = await c.req.json();
      } catch {
        return c.json({ error: "request body must be valid JSON", code: "bad_request" }, 400);
      }
      const file = (request as Partial<RestoreRequest> | null)?.file;
      if (typeof file !== "string") {
        return c.json({ error: "file must be a backup file name", code: "bad_request" }, 400);
      }
      const found = await backup.readRestorable(file);
      if (!found.ok) {
        if (found.reason === "bad_name") {
          return c.json({ error: "file is not a backup file name", code: "bad_request" }, 400);
        }
        if (found.reason === "not_found") {
          return c.json({ error: "no such backup", code: "no_backup" }, 404);
        }
        return c.json(invalid(found.issues), 400);
      }
      // The backup folder may be shared or synced, so the file is untrusted. Its gateway comes
      // back only when empty or loopback; otherwise this Mac's gateway stays (an import always keeps it).
      const { gateway, refused } = validateRestoredGateway(found.gateway);
      const before = (await store.read()).settings.gateway.baseUrl;
      const blocked = await riceBlocked(found.rice);
      if (blocked.length > 0) return c.json(invalid(blocked), 400);
      const applied = await applyReplace(found.config, true, gateway, found.rice);
      if (applied === null) {
        return c.json(
          { error: "restore is only offered for a fresh config", code: "not_fresh" },
          409,
        );
      }
      if (applied.riceWriteFailed) return c.json(riceWriteError, 500);
      const restored = applied.config;
      // Response contract: the restored config, plus `restoreNotes` ONLY when non-empty. A note
      // is a stable code for the web app. `"gateway_not_restored"`: the backup gateway was not empty
      // and not loopback, so this Mac's gateway was kept. `"ai_token_not_restored"`: the restored gateway is
      // not the default (same-origin) and no AI token is stored, because backups never hold the token.
      const notes: RestoreNote[] = [];
      // Only when the refused gateway differs from the one this Mac keeps.
      const refusedUrl = (found.gateway as { baseUrl?: unknown } | null | undefined)?.baseUrl;
      if (refused && refusedUrl !== before) notes.push("gateway_not_restored");
      if (restored.settings.gateway.baseUrl !== "" && (await aiToken.get()) === null) {
        notes.push("ai_token_not_restored");
      }
      // `"widgets_off"` (added by `answer`): widgets arrived with the backup and start switched off.
      return c.json(answer(applied, notes));
    })
    .patch("/", async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: "request body must be valid JSON", code: "bad_request" }, 400);
      }
      // A list of switched-off widgets keeps only widgets that exist on this Mac, so a stale id
      // (a deleted widget) never uses up the cap. A malformed id still reaches the validator.
      if (isRecord(body) && Array.isArray(body.disabledWidgets)) {
        // When the rice folder cannot be read, nothing is pruned: a switch is never lost by a read error.
        const found = await widgetFolderIds(riceDir);
        if (found !== null) {
          const onDisk = new Set(found);
          body = {
            ...body,
            disabledWidgets: body.disabledWidgets.filter(
              (id) => !(typeof id === "string" && WIDGET_ID_PATTERN.test(id) && !onDisk.has(id)),
            ),
          };
        }
      }

      let patch: ReturnType<typeof validateSettingsPatch>;
      try {
        patch = validateSettingsPatch(body);
      } catch (err) {
        if (err instanceof ValidationError) {
          return c.json({ error: err.message, code: "validation_failed" }, 400);
        }
        throw err;
      }

      if (typeof patch.backupDir === "string") {
        try {
          await probeWritableDir(patch.backupDir);
        } catch {
          return c.json(
            {
              error:
                "The backup folder does not exist and cannot be created, or cannot be written.",
              code: "validation_failed",
            },
            400,
          );
        }
      }

      const config = await store.patchSettings(patch);
      bus.publish({ type: "config", data: config });
      return c.json(config);
    })
    .post("/detect-location", async (c) => {
      const location = await detectLocationByIp();
      if (!location) {
        return c.json({ error: "could not detect location from IP", code: "detect_failed" }, 503);
      }
      // One lookup per click. It never turns on auto-detect, which would repeat the IP lookup
      // at every daemon start (the welcome card and docs/privacy.md promise one request).
      const config = await store.patchSettings({ location: { ...location, auto: false } });
      bus.publish({ type: "config", data: config });
      return c.json(config);
    });
}
