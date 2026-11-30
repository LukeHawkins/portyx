import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { DEFAULT_BACKGROUND, type HideableTile, type PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FirstRunWelcome } from "@web/components/first-run-welcome";
import { useUiStore } from "@web/store/ui";

const origFetch = globalThis.fetch;
let calls: Array<{ url: string; method: string; body: unknown }> = [];
let current: PortyxConfig;
let backupBody: unknown = null;
let healthBody: unknown = null;

function config(over: Record<string, unknown> = {}): PortyxConfig {
  return {
    services: [],
    shortcuts: [],
    settings: {
      displayName: "Sam",
      background: { ...DEFAULT_BACKGROUND, lightGradient: "mist" },
      location: { lat: 0, lon: 0, label: "Unset", auto: false },
      onboarded: false,
      ...over,
    },
  } as unknown as PortyxConfig;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  backupBody = null;
  healthBody = null;
  useUiStore.setState({ connected: true });
  current = config();
  globalThis.fetch = mock((url: string, opts?: RequestInit) => {
    const method = opts?.method ?? "GET";
    const body = opts?.body ? JSON.parse(String(opts.body)) : undefined;
    calls.push({ url: String(url), method, body });
    if (String(url).endsWith("/api/config/backup")) return Promise.resolve(json(backupBody ?? {}));
    if (String(url).endsWith("/api/health")) return Promise.resolve(json(healthBody ?? {}));
    if (String(url).endsWith("/api/config/restore")) {
      current = config({ onboarded: true });
      return Promise.resolve(json(current));
    }
    if (String(url).startsWith("/api/location/search")) {
      return Promise.resolve(
        json({ results: [{ label: "Lisbon, Portugal", lat: 38.72, lon: -9.14 }] }),
      );
    }
    if (String(url).endsWith("/detect-location")) {
      current = config({ location: { lat: 1, lon: 2, label: "Detected", auto: true } });
      return Promise.resolve(json(current));
    }
    if (method === "PATCH") {
      const s = current.settings as unknown as Record<string, unknown>;
      current = {
        ...current,
        settings: { ...s, ...(body as object) },
      } as unknown as PortyxConfig;
      if ((body as { location?: object }).location) {
        (current.settings as unknown as { location: object }).location = {
          ...(s.location as object),
          ...(body as { location: object }).location,
        };
      }
      return Promise.resolve(json(current));
    }
    return Promise.resolve(json(current));
  }) as never;
});
afterEach(() => {
  cleanup();
  useUiStore.setState({ previewHiddenTiles: null });
  globalThis.fetch = origFetch;
});

function renderCard(c: PortyxConfig = current, seedHealth = true) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  qc.setQueryData(["config"], c);
  if (seedHealth) qc.setQueryData(["health"], healthBody ?? {});
  render(
    <QueryClientProvider client={qc}>
      <FirstRunWelcome />
    </QueryClientProvider>,
  );
  return qc;
}
/** Poll until the card is gone. (RTL waitFor on a removed dialog is very slow in happy-dom.) */
async function gone() {
  for (let i = 0; i < 40 && screen.queryByText("Welcome. Make it yours."); i++) {
    await new Promise((r) => setTimeout(r, 25));
  }
  expect(screen.queryByText("Welcome. Make it yours.")).toBeNull();
}
const patches = () => calls.filter((c) => c.method === "PATCH");

test("shows nothing when onboarded is true or absent", () => {
  renderCard(config({ onboarded: true }));
  expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
  cleanup();
  renderCard(config({ onboarded: undefined }));
  expect(screen.queryByText("Welcome. Make it yours.")).toBeNull();
});

test("shows the card on a fresh install with the name prefilled and sends no IP lookup", () => {
  renderCard();
  expect(screen.getByText("Welcome. Make it yours.")).toBeTruthy();
  expect((screen.getByLabelText("Your name") as HTMLInputElement).value).toBe("Sam");
  expect(screen.getByText(/Sends one request to an IP lookup service/)).toBeTruthy();
  expect(calls.some((c) => c.url.endsWith("/detect-location"))).toBe(false);
});

test("city search lists results and picking one saves the location", async () => {
  renderCard();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Lisb" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(await screen.findByRole("button", { name: "Lisbon, Portugal" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({
    location: { label: "Lisbon, Portugal", lat: 38.72, lon: -9.14, auto: false },
  });
});

test("a too-short search shows an inline alert and sends no request", () => {
  renderCard();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "a" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(screen.getByRole("alert").textContent).toContain("at least 2 letters");
  expect(calls.some((c) => c.url.startsWith("/api/location/search"))).toBe(false);
});

test("Detect my location runs the IP lookup once and leaves auto off", async () => {
  renderCard();
  fireEvent.click(screen.getByRole("button", { name: "Detect my location" }));
  await waitFor(() => expect(screen.getByText("Detected")).toBeTruthy());
  expect(calls.filter((c) => c.url.endsWith("/detect-location"))).toHaveLength(1);
  expect(patches()[0].body).toEqual({ location: { auto: false } });
});

test("a background swatch saves the gradient and unpairs the light gradient", async () => {
  renderCard();
  fireEvent.click(screen.getByRole("button", { name: "Dusk gradient" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0].body).toEqual({
    background: { mode: "gradient", gradient: "dusk", lightGradient: null },
  });
});

test("Skip PATCHes onboarded true and the pre-selected look, and closes the card", async () => {
  renderCard();
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  await gone();
  expect(patches()).toHaveLength(1);
  expect(patches()[0].body).toEqual({
    onboarded: true,
    hiddenTiles: ["localhost", "now-playing", "quick-launch"],
  });
});

test("Done saves a changed name with onboarded true", async () => {
  renderCard();
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: " Alex " } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await gone();
  expect(patches()[0].body).toEqual({
    onboarded: true,
    displayName: "Alex",
    hiddenTiles: ["localhost", "now-playing", "quick-launch"],
  });
});

test("Add your first shortcut saves, closes, then fires portyx:add-shortcut", async () => {
  const heard = mock(() => {});
  window.addEventListener("portyx:add-shortcut", heard);
  try {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Add your first shortcut" }));
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Welcome. Make it yours.")).toBeNull();
    expect(patches()[0].body).toEqual({
      onboarded: true,
      hiddenTiles: ["localhost", "now-playing", "quick-launch"],
    });
  } finally {
    window.removeEventListener("portyx:add-shortcut", heard);
  }
});

test("a failed save keeps the card open and shows an inline alert", async () => {
  renderCard();
  globalThis.fetch = mock(() => Promise.resolve(json({ error: "Disk is full" }, 500))) as never;
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Disk is full");
  expect(screen.getByText("Welcome. Make it yours.")).toBeTruthy();
});

test("a backup restore is offered first, as the primary action, with its date", async () => {
  backupBody = { restore: { file: "config-1.json", exportedAt: "2026-10-30T10:00:00.000Z" } };
  renderCard();
  const restore = await screen.findByRole("button", { name: /^Restore your backup from / });
  const date = new Date("2026-10-30T10:00:00.000Z").toLocaleDateString();
  expect(restore.textContent).toBe(`Restore your backup from ${date}`);
  const buttons = within(screen.getByRole("dialog", { hidden: true })).getAllByRole("button", {
    hidden: true,
  });
  const labels = buttons.map((b) => b.textContent);
  const footer = labels.slice(labels.indexOf(restore.textContent as string));
  expect(footer[0]).toBe(restore.textContent as string);
  expect(footer.indexOf("Add your first shortcut")).toBeGreaterThan(0);
  fireEvent.click(restore);
  await waitFor(() =>
    expect(calls.some((c) => c.url.endsWith("/api/config/restore") && c.method === "POST")).toBe(
      true,
    ),
  );
});

test("without a backup there is no restore button", async () => {
  renderCard();
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.queryByRole("button", { name: /Restore your backup/ })).toBeNull();
});

test("the shortcut event still fires when a config update unmounts the card first", async () => {
  const heard = mock(() => {});
  window.addEventListener("portyx:add-shortcut", heard);
  try {
    let release: (r: Response) => void = () => {};
    const qc = renderCard();
    const base = globalThis.fetch;
    globalThis.fetch = mock((url: string, opts?: RequestInit) =>
      opts?.method === "PATCH"
        ? new Promise<Response>((r) => {
            release = r;
          })
        : (base as typeof fetch)(url, opts),
    ) as never;
    fireEvent.click(screen.getByRole("button", { name: "Add your first shortcut" }));
    // The daemon pushes the new config over SSE before the PATCH answers: the card unmounts.
    qc.setQueryData(["config"], config({ onboarded: true }));
    await gone();
    release(json(config({ onboarded: true })));
    await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
  } finally {
    window.removeEventListener("portyx:add-shortcut", heard);
  }
});

test("Skip never fires the shortcut event", async () => {
  const heard = mock(() => {});
  window.addEventListener("portyx:add-shortcut", heard);
  try {
    renderCard();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    await gone();
    expect(heard).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("portyx:add-shortcut", heard);
  }
});

test("the city results collapse after a pick", async () => {
  renderCard();
  fireEvent.change(screen.getByLabelText("Search for a city"), { target: { value: "Lisb" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(await screen.findByLabelText("Search results")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Lisbon, Portugal" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByLabelText("Search results")).toBeNull();
});

test("the body scrolls inside the card and Skip and Done sit outside the scroller", () => {
  renderCard();
  const body = screen.getByTestId("welcome-body");
  expect(body.className).toContain("overflow-y-auto");
  expect(screen.getByRole("dialog", { hidden: true }).className).toContain("overflow-hidden");
  expect(body.contains(screen.getByRole("button", { name: "Skip" }))).toBe(false);
  expect(body.contains(screen.getByRole("button", { name: "Done" }))).toBe(false);
});

test("the card is a mini About: the lockup, the description and the 2 links", () => {
  renderCard();
  const dlg = within(screen.getByRole("dialog", { hidden: true }));
  expect(dlg.getByRole("img", { name: "portyx", hidden: true })).toBeTruthy();
  expect(dlg.getByText(/Your homepage, made by asking\./)).toBeTruthy();
  expect(dlg.getByText("Made by Luke Hawkins")).toBeTruthy();
  const links = dlg.getAllByRole("link", { hidden: true });
  expect(links.map((a) => a.getAttribute("href"))).toEqual([
    "https://lukehawkins.eu",
    "https://github.com/LukeHawkins/portyx",
  ]);
  for (const a of links) {
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
  }
});

test("no card when the data folder is read-only", async () => {
  healthBody = { warnings: [{ code: "config_read_only", message: "Cannot save." }] };
  renderCard();
  await gone();
});

test("offline shows a Reconnecting line inside the card", () => {
  useUiStore.setState({ connected: false });
  renderCard();
  const line = screen.getByText("Reconnecting…");
  expect(screen.getByRole("dialog", { hidden: true }).contains(line)).toBe(true);
});

test("buttons use aria-disabled, not disabled, while a save is pending", async () => {
  renderCard();
  globalThis.fetch = mock(() => new Promise<Response>(() => {})) as never;
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  const skip = await screen.findByRole("button", { name: "Skip" });
  expect(skip.getAttribute("aria-disabled")).toBe("true");
  expect((skip as HTMLButtonElement).disabled).toBe(false);
  const before = fetchCount();
  fireEvent.click(skip);
  expect(fetchCount()).toBe(before);
});
const fetchCount = () =>
  (globalThis.fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length;

test("nothing shows while the health query is pending", async () => {
  globalThis.fetch = mock(() => new Promise<Response>(() => {})) as never;
  renderCard(current, false);
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("Welcome. Make it yours.")).toBeNull();
});

test("a failed Add your first shortcut does not open the form on a later unmount", async () => {
  const heard = mock(() => {});
  window.addEventListener("portyx:add-shortcut", heard);
  try {
    const qc = renderCard();
    globalThis.fetch = mock(() => Promise.resolve(json({ error: "Disk is full" }, 500))) as never;
    fireEvent.click(screen.getByRole("button", { name: "Add your first shortcut" }));
    await screen.findByRole("alert");
    qc.setQueryData(["config"], config({ onboarded: true }));
    await gone();
    expect(heard).toHaveBeenCalledTimes(0);
  } finally {
    window.removeEventListener("portyx:add-shortcut", heard);
  }
});

// --- Pick a look ---------------------------------------------------------------------------

const BALANCED: HideableTile[] = ["localhost", "now-playing", "quick-launch"];
const ALL: HideableTile[] = [
  "todo",
  "localhost",
  "quick-launch",
  "weather",
  "now-playing",
  "shortcuts",
];
const lookButton = (name: RegExp) => screen.getByRole("button", { name });

test("Pick a look shows three choices with Balanced pre-selected", () => {
  renderCard();
  expect(screen.getByText("Pick a look")).toBeTruthy();
  expect(lookButton(/^Calm/).getAttribute("aria-pressed")).toBe("false");
  expect(lookButton(/^Balanced/).getAttribute("aria-pressed")).toBe("true");
  expect(lookButton(/^Full/).getAttribute("aria-pressed")).toBe("false");
});

test("choosing a look previews it live and Done saves it as hiddenTiles", async () => {
  renderCard();
  expect(useUiStore.getState().previewHiddenTiles).toEqual(BALANCED);
  fireEvent.click(lookButton(/^Calm/));
  expect(useUiStore.getState().previewHiddenTiles).toEqual(ALL);
  expect(lookButton(/^Calm/).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await gone();
  expect(patches()[0].body).toEqual({ onboarded: true, hiddenTiles: ALL });
  // The preview ends with the card: the saved list takes over.
  expect(useUiStore.getState().previewHiddenTiles).toBeNull();
});

test("choosing Full on a config with no list saves no hiddenTiles", async () => {
  renderCard();
  fireEvent.click(lookButton(/^Full/));
  expect(useUiStore.getState().previewHiddenTiles).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await gone();
  expect(patches()[0].body).toEqual({ onboarded: true });
});

test("a config that already has a custom list keeps it and previews nothing", async () => {
  renderCard(config({ hiddenTiles: ["weather"] }));
  expect(screen.getByText(/Custom: your own mix/)).toBeTruthy();
  expect(useUiStore.getState().previewHiddenTiles).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  await gone();
  expect(patches()[0].body).toEqual({ onboarded: true });
});

test("Calm hides the Add your first shortcut button: the Shortcuts tile is not there to open", () => {
  renderCard();
  expect(screen.getByRole("button", { name: "Add your first shortcut" })).toBeTruthy();
  fireEvent.click(lookButton(/^Calm/));
  expect(screen.queryByRole("button", { name: "Add your first shortcut" })).toBeNull();
  expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Skip" })).toBeTruthy();
  fireEvent.click(lookButton(/^Full/));
  expect(screen.getByRole("button", { name: "Add your first shortcut" })).toBeTruthy();
});

test("a custom list that hides Shortcuts also hides the button", () => {
  renderCard(config({ hiddenTiles: ["shortcuts"] }));
  expect(screen.queryByRole("button", { name: "Add your first shortcut" })).toBeNull();
});

test("an explicit empty list is Full, not 'nothing chosen'", () => {
  renderCard(config({ hiddenTiles: [] }));
  expect(lookButton(/^Full/).getAttribute("aria-pressed")).toBe("true");
  expect(lookButton(/^Balanced/).getAttribute("aria-pressed")).toBe("false");
  expect(useUiStore.getState().previewHiddenTiles).toEqual([]);
});
