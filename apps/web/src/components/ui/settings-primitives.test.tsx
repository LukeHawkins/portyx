import { expect, test } from "bun:test";
import { focusRing, primaryBtnCls } from "@web/components/ui/settings-primitives";

test("focusRing is one solid foreground ring with an offset", () => {
  expect(focusRing).toContain("focus-visible:ring-foreground");
  expect(focusRing).toContain("focus-visible:ring-offset-2");
  expect(focusRing).not.toMatch(/ring-accent/);
});

test("primary button uses the same solid ring", () => {
  expect(primaryBtnCls).toContain("focus-visible:ring-foreground");
  expect(primaryBtnCls).not.toMatch(/ring-accent/);
});
