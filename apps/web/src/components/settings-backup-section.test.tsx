import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import type { BackupStatus, PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { backupStatusText, SettingsBackupSection } from "./settings-backup-section";

afterEach(cleanup);

const config: PortyxConfig = {
  services: [],
  shortcuts: [{ id: "a", kind: "url", target: "https://a.example", category: "x", pinned: false }],
  settings: {
    theme: "dark",
    showShortcutLabels: true,
    showClockSweep: true,
    accentColor: null,
    backupDir: null,
    displayName: "testuser",
    background: { mode: "gradient", gradient: "midnight", color: "#0b0d12" },
    wallpapersDir: null,
    wallpaper: null,
    location: { lat: 0, lon: 0, label: "Nowhere" },
    intervals: { services: 5000, nowPlaying: 2000, weather: 900000 },
    gateway: { baseUrl: "http://localhost:8787" },
    overlayOpacity: 1,
    searchHistory: true,
  },
} as unknown as PortyxConfig;

const off: BackupStatus = {
  dir: "/Users/me/Library/Application Support/portyx/backups",
  isDefault: true,
  lastBackupAt: null,
  count: 0,
  error: null,
  restore: null,
};

let importResponse: () => Response;
let themeState: Record<string, unknown> = { path: "/r/theme.css", exists: false };
const calls: string[] = [];
const origFetch = globalThis.fetch;

beforeAll(() => {
  globalThis.fetch = mock(async (url: string) => {
    calls.push(String(url));
    if (String(url).endsWith("/api/config/backup")) return Response.json(off);
    if (String(url).endsWith("/api/config/import")) return importResponse();
    if (String(url).endsWith("/api/theme")) return Response.json(themeState);
    if (String(url).includes("/api/theme/incoming/")) {
      themeState = { ...themeState, incoming: false };
      return Response.json(themeState);
    }
    return Response.json(config);
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = origFetch;
});
beforeEach(() => {
  calls.length = 0;
  themeState = { path: "/r/theme.css", exists: false };
});

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData<PortyxConfig>(["config"], config);
  render(
    <QueryClientProvider client={queryClient}>
      <SettingsBackupSection configData={config} />
    </QueryClientProvider>,
  );
  return queryClient;
}

function chooseFile(content: string) {
  const input = screen.getByLabelText("Config file to import");
  const file = new File([content], "bad.json", { type: "application/json" });
  fireEvent.change(input, { target: { files: [file] } });
}

test("choosing a file asks for confirmation and does not POST yet", async () => {
  mount();
  chooseFile("{}");
  await screen.findByText("This replaces all shortcuts, services and settings.");
  // The theme and the widgets in the file are held back: the confirm text says so.
  expect(
    screen.getByText(
      "A theme in the file waits for you to accept it, and its widgets arrive switched off.",
    ),
  ).toBeTruthy();
  expect(calls.some((u) => u.endsWith("/api/config/import"))).toBe(false);
});

test("a 400 lists the issues and leaves the current config untouched", async () => {
  importResponse = () =>
    Response.json(
      {
        error: "Config is invalid",
        code: "invalid_config",
        details: { issues: ["settings.theme: bad", "shortcuts: bad"] },
      },
      { status: 400 },
    );
  const queryClient = mount();
  chooseFile("{}");
  fireEvent.click(await screen.findByText("Replace everything"));

  await screen.findByText("settings.theme: bad");
  expect(screen.getByText("shortcuts: bad")).toBeTruthy();
  expect(screen.getByText(/current config is unchanged/)).toBeTruthy();
  expect(queryClient.getQueryData<PortyxConfig>(["config"])).toBe(config);
});

test("a file that is not JSON is rejected before any POST", async () => {
  mount();
  chooseFile("{not json");
  fireEvent.click(await screen.findByText("Replace everything"));
  await screen.findByText("The file is not valid JSON");
  expect(calls.some((u) => u.endsWith("/api/config/import"))).toBe(false);
});

test("a good import stores the returned config", async () => {
  const next = { ...config, shortcuts: [] } as PortyxConfig;
  importResponse = () => Response.json(next);
  const queryClient = mount();
  chooseFile("{}");
  fireEvent.click(await screen.findByText("Replace everything"));
  await waitFor(() => expect(queryClient.getQueryData<PortyxConfig>(["config"])).toEqual(next));
});

test("an import that brings widgets says they are off and offers Settings > Widgets", async () => {
  const next = { ...config, restoreNotes: ["widgets_off"], widgetsOff: ["a", "b"] };
  importResponse = () => Response.json(next);
  const queryClient = mount();
  chooseFile("{}");
  fireEvent.click(await screen.findByText("Replace everything"));
  await screen.findByText(
    "2 widgets came with this setup. They are code, so they are off until you turn them on in Settings > Widgets.",
  );
  expect(screen.getByRole("button", { name: "Open Widgets" })).toBeTruthy();
  // The cached config holds no import-only fields.
  const cached = queryClient.getQueryData<Record<string, unknown>>(["config"]);
  expect(cached && "widgetsOff" in cached).toBe(false);
  expect(cached && "restoreNotes" in cached).toBe(false);
});

test("an import with no widgets shows no widgets note", async () => {
  importResponse = () => Response.json(config);
  mount();
  chooseFile("{}");
  fireEvent.click(await screen.findByText("Replace everything"));
  await screen.findByText("Config imported");
  expect(screen.queryByText(/came with this setup/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Open Widgets" })).toBeNull();
});

test("an import that replaced files says where the copies are, and the cache holds no note fields", async () => {
  const next = {
    ...config,
    restoreNotes: ["rice_files_replaced"],
    replacedFiles: ["a.css", "b.css", "c.css"],
    replacedDir: "/r/replaced-1",
  };
  importResponse = () => Response.json(next);
  const queryClient = mount();
  chooseFile("{}");
  fireEvent.click(await screen.findByText("Replace everything"));
  await screen.findByText("Your 3 files were kept as copies in /r/replaced-1");
  const cached = queryClient.getQueryData<Record<string, unknown>>(["config"]);
  expect(cached && "replacedFiles" in cached).toBe(false);
  expect(cached && "replacedDir" in cached).toBe(false);
});

test("an import with no replaced files shows no copies note", async () => {
  importResponse = () => Response.json(config);
  mount();
  chooseFile("{}");
  fireEvent.click(await screen.findByText("Replace everything"));
  await screen.findByText("Config imported");
  expect(screen.queryByText(/kept as cop/)).toBeNull();
});

test("an import that brought a theme asks Use or Discard, and Discard posts discard", async () => {
  importResponse = () => {
    themeState = { ...themeState, incoming: true };
    return Response.json({ ...config, restoreNotes: ["theme_incoming"], themeIncoming: true });
  };
  const queryClient = mount();
  chooseFile("{}");
  fireEvent.click(await screen.findByText("Replace everything"));
  await screen.findByText("A theme came with this setup. Use it?");
  const cached = queryClient.getQueryData<Record<string, unknown>>(["config"]);
  expect(cached && "themeIncoming" in cached).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  await waitFor(() => expect(calls).toContain("/api/theme/incoming/discard"));
  await waitFor(() => expect(screen.queryByText(/A theme came with this setup/)).toBeNull());
});

test("no theme question when the import brought no theme", async () => {
  importResponse = () => Response.json(config);
  mount();
  chooseFile("{}");
  fireEvent.click(await screen.findByText("Replace everything"));
  await screen.findByText("Config imported");
  expect(screen.queryByText(/A theme came with this setup/)).toBeNull();
});

test("backupStatusText covers none yet, error and a healthy backup", () => {
  expect(backupStatusText(off)).toBe("No backup yet");
  expect(backupStatusText({ ...off, dir: "/b", error: "disk full" })).toBe(
    "Backup failed: disk full",
  );
  expect(
    backupStatusText({ ...off, dir: "/b", lastBackupAt: "2026-10-31T10:00:00.000Z", count: 3 }),
  ).toContain("3 copies");
});

test("Choose… saves the chosen folder as backupDir", async () => {
  const bodies: string[] = [];
  const prev = globalThis.fetch;
  globalThis.fetch = mock(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith("/api/system/choose-folder")) return Response.json({ path: "/b/dir" });
    if (init?.method === "PATCH") bodies.push(String(init.body));
    return String(url).endsWith("/api/config/backup") ? Response.json(off) : Response.json(config);
  }) as unknown as typeof fetch;
  mount();
  await waitFor(() =>
    expect(screen.getByLabelText<HTMLInputElement>("Backup folder").value).toBe(off.dir),
  );
  fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
  await waitFor(() => expect(bodies).toEqual([JSON.stringify({ backupDir: "/b/dir" })]));
  expect(screen.getByLabelText<HTMLInputElement>("Backup folder").value).toBe("/b/dir");
  globalThis.fetch = prev;
});

test("Replace everything stays focusable while pending: aria-disabled, one request", async () => {
  const prev = globalThis.fetch;
  let imports = 0;
  globalThis.fetch = mock((url: string) => {
    if (String(url).endsWith("/api/config/import")) {
      imports++;
      return new Promise<Response>(() => {});
    }
    return Promise.resolve(Response.json(String(url).endsWith("/backup") ? off : config));
  }) as unknown as typeof fetch;
  mount();
  chooseFile("{}");
  const btn = await screen.findByRole("button", { name: "Replace everything" });
  btn.focus();
  fireEvent.click(btn);
  const busy = await screen.findByRole("button", { name: "Importing…" });
  expect(busy.hasAttribute("disabled")).toBe(false);
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(busy);
  fireEvent.click(busy);
  expect(imports).toBe(1);
  const importBtn = screen.getByRole("button", { name: "Import" });
  expect(importBtn.hasAttribute("disabled")).toBe(false);
  expect(importBtn.getAttribute("aria-disabled")).toBe("true");
  globalThis.fetch = prev;
});

test("the default folder shows in the field with the one-line note and no Use default button", async () => {
  mount();
  await screen.findByText(
    "Backups stay on this Mac. For a copy that survives a lost Mac, choose a folder in iCloud Drive.",
  );
  const input = screen.getByLabelText("Backup folder") as HTMLInputElement;
  expect(input.value).toBe(off.dir);
  expect(screen.queryByText("Use default")).toBeNull();
});
