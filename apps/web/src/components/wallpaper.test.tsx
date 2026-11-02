import { afterEach, beforeEach, expect, test } from "bun:test";
import type { BackgroundSettings, PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { Wallpaper } from "@web/components/wallpaper";
import { GRADIENT_CSS } from "@web/lib/backgrounds";
import { useUiStore } from "@web/store/ui";
import { renderToStaticMarkup } from "react-dom/server";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

/**
 * What the element really paints. happy-dom drops oklch gradients from `el.style`, so the
 * test serialises the component with react-dom/server, which keeps the style verbatim.
 */
function painted(qc: QueryClient): string {
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <Wallpaper />
    </QueryClientProvider>,
  );
  return html.match(/^<div[^>]*? style="([^"]*)"/)?.[1].replaceAll("&amp;", "&") ?? "";
}

let lastClient: QueryClient;

function renderWith(
  background: BackgroundSettings | undefined,
  wallpaper: string | null,
  loaded = true,
) {
  const config = {
    services: [],
    shortcuts: [],
    settings: {
      theme: "dark",
      showShortcutLabels: true,
      showClockSweep: true,
      accentColor: null,
      backupDir: null,
      displayName: "t",
      background,
      wallpapersDir: "/pics",
      wallpaper,
      location: { lat: 0, lon: 0, label: "x" },
      intervals: { services: 5000, nowPlaying: 2000, weather: 900000 },
      gateway: { baseUrl: "" },
      overlayOpacity: 1,
      searchHistory: true,
    },
  } as unknown as PortyxConfig;
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  if (loaded) qc.setQueryData(["config"], config);
  // A folder with images is cached: the first-image fallback must still never fire.
  qc.setQueryData(["wallpapers"], { dir: "/pics", wallpapers: ["a.jpg", "b.jpg"], error: null });
  lastClient = qc;
  const { container } = render(
    <QueryClientProvider client={qc}>
      <Wallpaper />
    </QueryClientProvider>,
  );
  return container.firstElementChild as HTMLElement;
}

const base: BackgroundSettings = { mode: "gradient", gradient: "midnight", color: "#123456" };

test("gradient mode shows the preset and no image, even with a wallpaper selected", () => {
  const el = renderWith({ ...base, gradient: "dusk" }, "a.jpg");
  expect(el.getAttribute("data-background-mode")).toBe("gradient");
  expect(el.getAttribute("data-background-value")).toBe("dusk");
  expect(painted(lastClient)).toContain(GRADIENT_CSS.dusk.slice(0, 60));
  expect(painted(lastClient)).not.toContain(GRADIENT_CSS.midnight.slice(0, 60));
  expect(GRADIENT_CSS.dusk).toContain("oklch(0.22 0.05 305)");
  expect(el.querySelector("img")).toBeNull();
});

test("missing background setting falls back to the default gradient with no image", () => {
  const el = renderWith(undefined, null);
  expect(el.getAttribute("data-background-mode")).toBe("gradient");
  expect(el.querySelector("img")).toBeNull();
});

test("colour mode paints the solid colour", () => {
  const el = renderWith({ ...base, mode: "color" }, "a.jpg");
  expect(el.getAttribute("data-background-value")).toBe("#123456");
  expect(painted(lastClient)).toMatch(/#123456|rgb\(18, 52, 86\)/);
  expect(el.querySelector("img")).toBeNull();
});

test("image mode with no wallpaper selected shows no image (no first-image fallback)", () => {
  const el = renderWith({ ...base, mode: "image" }, null);
  expect(el.querySelector("img")).toBeNull();
});

test("image mode with a wallpaper selected shows that image", () => {
  const el = renderWith({ ...base, mode: "image" }, "b.jpg");
  expect(el.querySelector("img")?.getAttribute("src")).toBe("/api/wallpapers/b.jpg");
});

test("before the config loads it paints the cached background, not the default", () => {
  localStorage.setItem(
    "portyx.background",
    JSON.stringify({ background: { ...base, mode: "color", color: "#123456" }, wallpaper: null }),
  );
  const el = renderWith(undefined, null, false);
  expect(el.getAttribute("data-background-mode")).toBe("color");
  expect(painted(lastClient)).toMatch(/#123456|rgb\(18, 52, 86\)/);
});

test("with no cache and no config it paints the default gradient", () => {
  const el = renderWith(undefined, null, false);
  expect(el.getAttribute("data-background-value")).toBe("midnight");
});

test("a loaded config refreshes the cache", () => {
  renderWith({ ...base, gradient: "ember" }, "a.jpg");
  const cached = JSON.parse(localStorage.getItem("portyx.background") ?? "null");
  expect(cached.background.gradient).toBe("ember");
  expect(cached.wallpaper).toBe("a.jpg");
});

test("a cached image shows before the config loads only in image mode", () => {
  localStorage.setItem(
    "portyx.background",
    JSON.stringify({ background: { ...base, mode: "image" }, wallpaper: "b.jpg" }),
  );
  expect(renderWith(undefined, null, false).querySelector("img")?.getAttribute("src")).toBe(
    "/api/wallpapers/b.jpg",
  );
});

test("light theme paints lightGradient when set; dark theme paints gradient", () => {
  const bg: BackgroundSettings = { ...base, lightGradient: "mist" };
  useUiStore.setState({ theme: "light" });
  try {
    const el = renderWith(bg, null);
    expect(el.getAttribute("data-background-value")).toBe("mist");
    cleanup();
    useUiStore.setState({ theme: "dark" });
    expect(renderWith(bg, null).getAttribute("data-background-value")).toBe("midnight");
    cleanup();
    useUiStore.setState({ theme: "light" });
    expect(
      renderWith({ ...base, lightGradient: null }, null).getAttribute("data-background-value"),
    ).toBe("midnight");
  } finally {
    useUiStore.setState({ theme: "dark" });
  }
});
