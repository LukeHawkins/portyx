import { ValidationError, validateSettingsPatch } from "@daemon/routes/config-validation";
import { rejectCrossOrigin } from "@daemon/routes/origin-guard";
import type { BackupService, ConfigStore, EventBus } from "@daemon/services";
import { detectLocationByIp } from "@daemon/services";
import {
  CONFIG_EXPORT_FORMAT,
  CONFIG_EXPORT_VERSION,
  type ConfigExport,
  type ImportErrorResponse,
  type PortyxConfig,
  type RestoreRequest,
} from "@shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { validateConfigExport } from "./config-import-validation";
import { rejectForeignOrigin } from "./origin-guard";

/** Import bodies above this are refused (a real config is a few KB). */
const IMPORT_MAX_BYTES = 1024 * 1024;

/**
 * `/api/config` — read the whole config (GET), patch settings (PATCH), and
 * export / import / backup / restore the whole document. Input is validated at this
 * edge; on success the new config is broadcast over the event bus so every open tab
 * converges. `afterReplace` re-scans services and shortcuts after a wholesale
 * replace (import / restore), the same refresh their own CRUD routes trigger.
 *
 * Writes that make the daemon act on the file system (import, restore, setting
 * `backupDir`) refuse a request from a non-loopback browser origin.
 */
export function configRoutes(
  store: ConfigStore,
  bus: EventBus,
  backup: BackupService,
  afterReplace: () => Promise<void>,
): Hono {
  /**
   * Replace the whole document through the store mutex and tell every tab. The backup
   * and wallpapers folders stay this Mac's own (`backupDir` and `wallpapersDir` are never
   * taken from a file). `onlyIfFresh`
   * makes the freshness check and the write one atomic step. Resolves to `null` when
   * refused.
   */
  async function applyReplace(
    incoming: PortyxConfig,
    onlyIfFresh: boolean,
  ): Promise<PortyxConfig | null> {
    // Back up the state just before it is replaced (no-op when backup is off or fresh).
    await backup.flush();
    const next = await store.replaceWith((current) => {
      if (onlyIfFresh && (current.shortcuts.length > 0 || current.services.length > 0)) return null;
      return {
        ...incoming,
        settings: {
          ...incoming.settings,
          backupDir: current.settings.backupDir,
          wallpapersDir: current.settings.wallpapersDir,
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
        const refused = rejectForeignOrigin(c);
        if (refused) return refused;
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
      const refused = rejectForeignOrigin(c);
      if (refused) return refused;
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
      const restored = await applyReplace(found.config, true);
      if (restored === null) {
        return c.json(
          { error: "restore is only offered for a fresh config", code: "not_fresh" },
          409,
        );
      }
      return c.json(restored);
    })
    .patch("/", async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: "request body must be valid JSON", code: "bad_request" }, 400);
      }

      // A website must not be able to point the daemon's backup writes at a folder it picks.
      if (typeof body === "object" && body !== null && "backupDir" in body) {
        const refused = rejectForeignOrigin(c);
        if (refused) return refused;
      }

      // The wallpapers folder makes the daemon read an arbitrary directory, so a
      // cross-site page must not be able to set it.
      if (typeof body === "object" && body !== null && "wallpapersDir" in body) {
        const refused = rejectCrossOrigin(c);
        if (refused) return refused;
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

      const config = await store.patchSettings(patch);
      bus.publish({ type: "config", data: config });
      return c.json(config);
    })
    .post("/detect-location", async (c) => {
      const location = await detectLocationByIp();
      if (!location) {
        return c.json({ error: "could not detect location from IP", code: "detect_failed" }, 503);
      }
      const config = await store.patchSettings({ location: { ...location, auto: true } });
      bus.publish({ type: "config", data: config });
      return c.json(config);
    });
}
