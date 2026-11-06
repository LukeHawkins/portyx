import { ValidationError, validateSettingsPatch } from "@daemon/routes/config-validation";
import type { BackupService, ConfigStore, EventBus } from "@daemon/services";
import { detectLocationByIp } from "@daemon/services";
import type { AiTokenStore } from "@daemon/services/ai-token-store";
import { probeWritableDir } from "@daemon/services/config-store";
import {
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  type ConfigExport,
  type ImportErrorResponse,
  type PortyxConfig,
  type RestoreNote,
  type RestoreRequest,
} from "@shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  validateConfigExport,
  validateLiveConfig,
  validateRestoredGateway,
} from "./config-import-validation";

/** Import bodies above this are refused (a real config is a few KB). */
const IMPORT_MAX_BYTES = 1024 * 1024;

/**
 * `/api/config` — read the whole config (GET), patch settings (PATCH), and
 * export / import / backup / restore the whole document. Input is validated at this
 * edge; on success the new config is broadcast over the event bus so every open tab
 * converges. `afterReplace` re-scans services and shortcuts after a wholesale
 * replace (import / restore), the same refresh their own CRUD routes trigger.

 * Cross-site and DNS-rebinding protection is the global request guard, not this file.
 */
export function configRoutes(
  store: ConfigStore,
  bus: EventBus,
  backup: BackupService,
  afterReplace: () => Promise<void>,
  wallpaperNames: () => Promise<string[]>,
  aiToken: AiTokenStore,
): Hono {
  // Outside edits of config.json (live and at start) follow the import rules.
  store.setExternalValidator(validateLiveConfig);

  /**
   * Replace the whole document through the store mutex and tell every tab. The backup
   * and wallpapers folders and the AI gateway stay this Mac's own (`backupDir`, `wallpapersDir`
   * and `gateway` are never taken from a file, so a file cannot repoint the AI token; `wallpaper` survives only if it exists in this Mac's folder). The one exception
   * is `gateway` on a restore, and only a loopback or empty one (see `validateRestoredGateway`): the caller passes it. `onlyIfFresh`
   * makes the freshness check and the write one atomic step. Resolves to `null` when
   * refused.
   */
  async function applyReplace(
    incoming: PortyxConfig,
    onlyIfFresh: boolean,
    restoredGateway: PortyxConfig["settings"]["gateway"] | null = null,
  ): Promise<PortyxConfig | null> {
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
        },
      };
    });
    if (next === null) return null;
    bus.publish({ type: "config", data: next });
    // Monitor refresh failures (network, disk) must not turn a done write into a 500.
    await afterReplace().catch(() => {});
    return next;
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
          c.json({ error: "import body is larger than 1 MB", code: "payload_too_large" }, 413),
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
        return c.json(await applyReplace(result.config, false));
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
      const restored = await applyReplace(found.config, true, gateway);
      if (restored === null) {
        return c.json(
          { error: "restore is only offered for a fresh config", code: "not_fresh" },
          409,
        );
      }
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
      return c.json(notes.length > 0 ? { ...restored, restoreNotes: notes } : restored);
    })
    .patch("/", async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: "request body must be valid JSON", code: "bad_request" }, 400);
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
