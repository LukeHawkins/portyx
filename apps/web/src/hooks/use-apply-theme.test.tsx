import { afterEach, expect, test } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import { isCssColor, useApplyTheme } from "@web/hooks/use-apply-theme";
import { useUiStore } from "@web/store/ui";

afterEach(() => {
  cleanup();
  useUiStore.setState({ accentColor: null });
  document.documentElement.style.removeProperty("--accent");
  document.documentElement.style.removeProperty("--accent-foreground");
});

test("isCssColor accepts hex, rgb, hsl and oklch", () => {
  for (const ok of [
    "#fff",
    "#1c3560",
    "#1c356080",
    "rgb(10, 20, 30)",
    "rgb(10 20 30 / 50%)",
    "hsl(200 50% 40%)",
    "oklch(0.7 0.15 250)",
  ]) {
    expect(isCssColor(ok)).toBe(true);
  }
});

test("isCssColor rejects url() and other values", () => {
  for (const bad of [
    "url(https://evil.test/x)",
    "red",
    "#12",
    "rgb(0,0,0); background:url(x)",
    "oklch(url(x))",
    "",
    5,
    null,
  ]) {
    expect(isCssColor(bad)).toBe(false);
  }
});

test("a valid accent is applied to the CSS custom properties", () => {
  useUiStore.setState({ accentColor: { accent: "oklch(0.7 0.15 250)", fg: "#000000" } });
  renderHook(() => useApplyTheme());
  expect(document.documentElement.style.getPropertyValue("--accent")).toBe("oklch(0.7 0.15 250)");
});

test("an accent holding url() is never set", () => {
  useUiStore.setState({ accentColor: { accent: "url(https://evil.test/x)", fg: "#000" } });
  renderHook(() => useApplyTheme());
  expect(document.documentElement.style.getPropertyValue("--accent")).toBe("");
  expect(document.documentElement.style.getPropertyValue("--accent-foreground")).toBe("");
});
