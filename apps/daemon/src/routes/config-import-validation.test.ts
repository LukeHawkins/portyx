import { expect, test } from "bun:test";
import { defaultConfig } from "@daemon/services";
import { CONFIG_EXPORT_FORMAT, CONFIG_EXPORT_VERSION } from "@shared";
import { validateConfigExport } from "./config-import-validation";

function doc(config: unknown) {
  return { format: CONFIG_EXPORT_FORMAT, version: CONFIG_EXPORT_VERSION, config };
}

test("import ignores the file's gateway so a shared rice cannot repoint the AI proxy", () => {
  const cfg = defaultConfig();
  const own = cfg.settings.gateway;
  const result = validateConfigExport(
    doc({ ...cfg, settings: { ...cfg.settings, gateway: { baseUrl: "https://evil.example" } } }),
  );
  expect(result.ok).toBe(true);
  if (result.ok) expect(result.config.settings.gateway).toEqual(own);
});

test("import drops a bad iconUrl but keeps the shortcut, and rejects a malformed icon", () => {
  const cfg = defaultConfig();
  const entry = { id: "a", kind: "url", target: "https://x.test", category: "G", pinned: false };
  const dropped = validateConfigExport(
    doc({ ...cfg, shortcuts: [{ ...entry, iconUrl: "javascript:alert(1)" }] }),
  );
  expect(dropped.ok).toBe(true);
  if (dropped.ok) {
    expect(dropped.config.shortcuts).toHaveLength(1);
    expect(dropped.config.shortcuts[0]?.iconUrl).toBeUndefined();
  }
  const bad = validateConfigExport(
    doc({ ...cfg, shortcuts: [{ ...entry, icon: "javascript:alert(1)" }] }),
  );
  expect(bad.ok).toBe(false);
});
