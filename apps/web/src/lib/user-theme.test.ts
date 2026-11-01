import { afterEach, expect, test } from "bun:test";
import type { ThemeState } from "@shared";
import { applyUserTheme, USER_THEME_LINK_ID } from "./user-theme";

const state = (over: Partial<ThemeState>): ThemeState => ({
  path: "/home/u/.config/portyx/theme.css",
  exists: true,
  version: "abc",
  error: null,
  ...over,
});
const link = () => document.getElementById(USER_THEME_LINK_ID);

afterEach(() => link()?.remove());

test("adds the link last in head with the version", () => {
  const appCss = document.createElement("link");
  document.head.appendChild(appCss);
  applyUserTheme(state({ version: "v1" }));
  expect(link()?.getAttribute("href")).toBe("/api/theme.css?v=v1");
  expect(document.head.lastElementChild).toBe(link());
  appCss.remove();
});

test("a new version changes the href on the same link", () => {
  applyUserTheme(state({ version: "v1" }));
  const first = link();
  applyUserTheme(state({ version: "v2" }));
  expect(link()).toBe(first);
  expect(link()?.getAttribute("href")).toBe("/api/theme.css?v=v2");
});

test("removes the link when the file is gone", () => {
  applyUserTheme(state({ version: "v1" }));
  applyUserTheme(state({ exists: false, version: null }));
  expect(link()).toBeNull();
});

test("a file that exists but has no version is not linked", () => {
  applyUserTheme(state({ version: null }));
  expect(link()).toBeNull();
});
