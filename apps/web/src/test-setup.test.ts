import { expect, test } from "bun:test";

test("happy-dom does not load external CSS or scripts (no network in tests)", () => {
  const { settings } = (window as unknown as { happyDOM: { settings: Record<string, unknown> } })
    .happyDOM;
  expect(settings.disableCSSFileLoading).toBe(true);
  expect(settings.disableJavaScriptFileLoading).toBe(true);
});
