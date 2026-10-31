import { afterEach, expect, mock, test } from "bun:test";
import { DEFAULT_BACKGROUND, type PortyxConfig, type WallpaperListResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BackgroundSection, imageEmptyState } from "@web/components/settings-background-section";

afterEach(cleanup);

function config(mode: "gradient" | "color" | "image", dir: string | null = null): PortyxConfig {
  return {
    services: [],
    shortcuts: [],
    settings: {
      background: { ...DEFAULT_BACKGROUND, mode },
      wallpapersDir: dir,
      wallpaper: dir ? "a.jpg" : null,
    },
  } as unknown as PortyxConfig;
}

function renderSection(
  mode: "gradient" | "color" | "image",
  list: WallpaperListResponse,
  dir: string | null = null,
) {
  const patches: unknown[] = [];
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  qc.setQueryData(["wallpapers"], list);
  render(
    <QueryClientProvider client={qc}>
      <BackgroundSection
        configData={config(mode, dir)}
        onPatch={(p) => patches.push(p)}
        pending={false}
      />
    </QueryClientProvider>,
  );
  return patches;
}

function stubFetch(handler: (url: string) => Response) {
  const orig = globalThis.fetch;
  globalThis.fetch = mock((url: string) => Promise.resolve(handler(String(url)))) as never;
  return () => {
    globalThis.fetch = orig;
  };
}
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("empty state text covers no folder, each error and an empty folder", () => {
  expect(imageEmptyState(null, null, 0)).toBe("Choose a folder with your own images.");
  expect(imageEmptyState("/x", "not_found", 0)).toContain("does not exist");
  expect(imageEmptyState("/x", "not_a_directory", 0)).toContain("is a file");
  expect(imageEmptyState("/x", "unreadable", 0)).toContain("cannot read");
  expect(imageEmptyState("/x", null, 0)).toContain("no images");
  expect(imageEmptyState("/x", null, 2)).toBeNull();
});

test("image mode with no folder shows the instruction and no thumbnails", () => {
  renderSection("image", { dir: null, wallpapers: [], error: null });
  expect(screen.getByText("Choose a folder with your own images.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Choose…" })).toBeTruthy();
  expect(screen.queryByLabelText(/Select wallpaper/)).toBeNull();
});

test("a folder error shows its instruction", () => {
  renderSection("image", { dir: "/gone", wallpapers: [], error: "not_found" });
  expect(screen.getByText(/does not exist/)).toBeTruthy();
});

test("choosing a thumbnail saves the image and switches to image mode", () => {
  const patches = renderSection("image", { dir: "/p", wallpapers: ["a.jpg"], error: null });
  fireEvent.click(screen.getByLabelText("Select wallpaper: a.jpg"));
  expect(patches).toEqual([{ wallpaper: "a.jpg", background: { mode: "image" } }]);
});

test("gradient mode shows a named swatch per preset and saves the choice", () => {
  const patches = renderSection("gradient", { dir: null, wallpapers: [], error: null });
  fireEvent.click(screen.getByLabelText("Dusk gradient"));
  expect(patches).toEqual([{ background: { gradient: "dusk" } }]);
});

test("Choose… saves the chosen folder and clears the selected image", async () => {
  const restore = stubFetch(() => json({ path: "/new" }));
  const patches = renderSection(
    "image",
    { dir: "/old", wallpapers: ["a.jpg"], error: null },
    "/old",
  );
  fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
  await waitFor(() => expect(patches.length).toBe(1));
  expect(patches[0]).toEqual({ wallpapersDir: "/new", wallpaper: null });
  restore();
});

test("Choose… cancelled does nothing", async () => {
  const restore = stubFetch(() => json({ path: null }));
  const patches = renderSection("image", { dir: "/old", wallpapers: [], error: null }, "/old");
  fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
  await wait(50);
  expect(patches).toEqual([]);
  restore();
});

test("Choose… error shows inline and keeps the text field", async () => {
  const restore = stubFetch(
    () => new Response(JSON.stringify({ error: "dialog failed", code: "x" }), { status: 500 }),
  );
  renderSection("image", { dir: "/old", wallpapers: [], error: null }, "/old");
  fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
  await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  expect(screen.getByLabelText<HTMLInputElement>(/Image folder/).value).toBe("/old");
  restore();
});

test("an empty path field saves null to go back to the default folder", () => {
  const patches = renderSection("image", { dir: "/old", wallpapers: [], error: null }, "/old");
  const input = screen.getByLabelText<HTMLInputElement>(/Image folder/);
  fireEvent.change(input, { target: { value: "  " } });
  fireEvent.submit(input);
  expect(patches).toEqual([{ wallpapersDir: null, wallpaper: null }]);
});

test("re-submitting the same folder does not clear the selected image", () => {
  const patches = renderSection("image", { dir: "/old", wallpapers: [], error: null }, "/old");
  fireEvent.submit(screen.getByLabelText(/Image folder/));
  expect(patches).toEqual([]);
});

test("saving the folder the default already points to keeps the selected image", () => {
  const patches = renderSection("image", { dir: "/env", wallpapers: [], error: null });
  const input = screen.getByLabelText<HTMLInputElement>(/Image folder/);
  fireEvent.change(input, { target: { value: "/env" } });
  fireEvent.submit(input);
  expect(patches).toEqual([{ wallpapersDir: "/env" }]);
});

test("dragging the custom colour sends one PATCH with the last value", async () => {
  const patches = renderSection("color", { dir: null, wallpapers: [], error: null });
  const input = screen.getByLabelText("Custom background colour");
  for (const c of ["#111111", "#222222", "#333333", "#444444", "#555555"]) {
    fireEvent.change(input, { target: { value: c } });
  }
  expect(patches).toEqual([]);
  await wait(450);
  expect(patches).toEqual([{ background: { color: "#555555" } }]);
});

test("blur saves a pending custom colour at once", () => {
  const patches = renderSection("color", { dir: null, wallpapers: [], error: null });
  const input = screen.getByLabelText("Custom background colour");
  fireEvent.change(input, { target: { value: "#abcdef" } });
  fireEvent.blur(input);
  expect(patches).toEqual([{ background: { color: "#abcdef" } }]);
});
