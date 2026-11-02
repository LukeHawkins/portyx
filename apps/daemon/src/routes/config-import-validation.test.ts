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

test("import rejects a shortcut with a non-http iconUrl or a malformed icon", () => {
  const cfg = defaultConfig();
  for (const extra of [{ iconUrl: "javascript:alert(1)" }, { icon: "javascript:alert(1)" }]) {
    const result = validateConfigExport(
      doc({
        ...cfg,
        shortcuts: [
          {
            id: "a",
            kind: "url",
            target: "https://x.test",
            category: "G",
            pinned: false,
            ...extra,
          },
        ],
      }),
    );
    expect(result.ok).toBe(false);
  }
});
