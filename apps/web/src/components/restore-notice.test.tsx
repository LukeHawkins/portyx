import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import type { BackupStatus, ThemeState } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  RESTORE_DISMISSED_KEY,
  RestoreNotice,
  replacedFilesNote,
  restoreNotes,
} from "./restore-notice";
import { OPEN_SETTINGS_EVENT } from "./tiles/weather-tile";

afterEach(cleanup);

const offered: BackupStatus = {
  dir: "/b",
  isDefault: false,
  lastBackupAt: "2026-10-30T10:00:00.000Z",
  count: 2,
  error: null,
  restore: { file: "/b/config-2026-10-30.json", exportedAt: "2026-10-30T10:00:00.000Z" },
};

let status: BackupStatus;
let restoreBody: unknown;
let restoreResponse: unknown;
let themeState: ThemeState;
let themePosts: string[];
const origFetch = globalThis.fetch;

beforeAll(() => {
  globalThis.fetch = mock(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith("/api/config/backup")) return Response.json(status);
    if (String(url).endsWith("/api/theme")) return Response.json(themeState);
    if (String(url).includes("/api/theme/incoming/")) {
      themePosts.push(`${init?.method} ${String(url)}`);
      themeState = { ...themeState, incoming: false };
      return Response.json(themeState);
    }
    if (String(url).endsWith("/api/config/restore")) {
      restoreBody = JSON.parse(String(init?.body));
      return Response.json(restoreResponse);
    }
    return Response.json({});
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = origFetch;
});
beforeEach(() => {
  localStorage.clear();
  restoreBody = undefined;
  themePosts = [];
  themeState = { path: "/r/theme.css", exists: false, version: null, error: null };
  restoreResponse = { services: [], shortcuts: [], settings: {} };
  status = offered;
});

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RestoreNotice />
    </QueryClientProvider>,
  );
  return queryClient;
}

test("shows the offer when restore is set", async () => {
  mount();
  await screen.findByText("Restore");
  expect(screen.getByText("Dismiss")).toBeTruthy();
});

test("renders nothing when there is no restore offer", async () => {
  status = { ...offered, restore: null };
  mount();
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("Restore")).toBeNull();
});

test("Restore sends the exact file that was offered", async () => {
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  await waitFor(() => expect(restoreBody).toEqual({ file: "/b/config-2026-10-30.json" }));
});

test("Dismiss hides the notice and is remembered for that file in a new tab", async () => {
  mount();
  fireEvent.click(await screen.findByText("Dismiss"));
  expect(screen.queryByText("Restore")).toBeNull();
  expect(localStorage.getItem(RESTORE_DISMISSED_KEY)).toBe("/b/config-2026-10-30.json");

  cleanup();
  mount(); // a new tab: same localStorage
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("Restore")).toBeNull();
});

test("a dismissed older backup does not hide a newer offer", async () => {
  localStorage.setItem(RESTORE_DISMISSED_KEY, "/b/config-old.json");
  mount();
  await screen.findByText("Restore");
});

test("Restore keeps focus while pending: aria-disabled, not disabled, one request only", async () => {
  let release: (r: Response) => void = () => {};
  let restoreCalls = 0;
  const prev = globalThis.fetch;
  globalThis.fetch = mock((url: string) => {
    if (String(url).endsWith("/api/config/restore")) {
      restoreCalls++;
      return new Promise<Response>((r) => {
        release = r;
      });
    }
    return Promise.resolve(Response.json(status));
  }) as unknown as typeof fetch;
  mount();
  const btn = await screen.findByRole("button", { name: "Restore" });
  btn.focus();
  fireEvent.click(btn);
  const busy = await screen.findByRole("button", { name: "Restoring…" });
  expect(busy.hasAttribute("disabled")).toBe(false);
  expect(busy.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(busy);
  fireEvent.click(busy);
  expect(restoreCalls).toBe(1);
  release(Response.json({ services: [], shortcuts: [], settings: {} }));
  globalThis.fetch = prev;
});

test("after a restore that left out the AI token, the notice says to reconnect it", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: {},
    restoreNotes: ["ai_token_not_restored"],
  };
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  expect(
    await screen.findByText(
      "Reconnect your AI backend in Settings: tokens are never stored in backups",
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/Pick your image folder/)).toBeNull();
});

test("after a restore with a gateway that is not on this Mac, the notice says to set it again", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: {},
    restoreNotes: ["gateway_not_restored"],
  };
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  expect(
    await screen.findByText(
      "Set your AI gateway again in Settings: a backup restores only a gateway on this Mac",
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/Reconnect your AI backend/)).toBeNull();
});

test("after a restore to image mode with no folder, the notice says to pick the folder again", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: { background: { mode: "image" }, wallpapersDir: null },
  };
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  expect(
    await screen.findByText("Pick your image folder again in Settings > Background"),
  ).toBeTruthy();
  expect(screen.queryByText(/Reconnect your AI backend/)).toBeNull();
});

test("a plain restore leaves no follow-up notes", async () => {
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  await waitFor(() => expect(restoreBody).toBeDefined());
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("OK")).toBeNull();
});

const widgetsNote = (n: number) =>
  `${n} widgets came with this setup. They are code, so they are off until you turn them on in Settings > Widgets.`;

test("after a restore with widgets, the notice says they are off and offers Settings > Widgets", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: {},
    restoreNotes: ["widgets_off"],
    widgetsOff: ["clock-face", "news"],
  };
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  expect(await screen.findByText(widgetsNote(2))).toBeTruthy();
  const opened: unknown[] = [];
  const onOpen = (e: Event) => opened.push((e as CustomEvent).detail);
  window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
  fireEvent.click(screen.getByRole("button", { name: "Open Widgets" }));
  window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
  expect(opened).toEqual([{ section: "widgets" }]);
});

test("one widget gets the singular sentence", async () => {
  restoreResponse = { services: [], shortcuts: [], settings: {}, widgetsOff: ["news"] };
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  expect(
    await screen.findByText(
      "1 widget came with this setup. It is code, so it is off until you turn it on in Settings > Widgets.",
    ),
  ).toBeTruthy();
});

test("restoreNotes adds the widgets note only when widgetsOff is not empty", () => {
  expect(restoreNotes({ services: [], shortcuts: [], settings: {} } as never)).toEqual([]);
  expect(
    restoreNotes({ services: [], shortcuts: [], settings: {}, widgetsOff: [] } as never),
  ).toEqual([]);
  expect(
    restoreNotes({
      services: [],
      shortcuts: [],
      settings: {},
      widgetsOff: ["a", "b", "c"],
    } as never),
  ).toEqual([widgetsNote(3)]);
});

test("a restore with no widgets shows no Open Widgets button", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: {},
    restoreNotes: ["gateway_not_restored"],
  };
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  await screen.findByText(/Set your AI gateway again/);
  expect(screen.queryByRole("button", { name: "Open Widgets" })).toBeNull();
});

test("a restore keeps the import-only fields out of the cached config", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: {},
    restoreNotes: ["widgets_off"],
    widgetsOff: ["news"],
  };
  const queryClient = mount();
  fireEvent.click(await screen.findByText("Restore"));
  await screen.findByText(/came with this setup/);
  const cached = queryClient.getQueryData<Record<string, unknown>>(["config"]);
  expect(cached && "widgetsOff" in cached).toBe(false);
  expect(cached && "restoreNotes" in cached).toBe(false);
});

test("replacedFilesNote says how many files were kept as copies and where", () => {
  expect(replacedFilesNote(2, "/Users/me/.config/portyx/replaced-1")).toBe(
    "Your 2 files were kept as copies in /Users/me/.config/portyx/replaced-1",
  );
  expect(replacedFilesNote(1, "/r")).toBe("Your 1 file was kept as a copy in /r");
  expect(replacedFilesNote(3, undefined)).toBe("Your 3 files were kept as copies");
});

test("restoreNotes adds the replaced-files note", () => {
  expect(
    restoreNotes({
      services: [],
      shortcuts: [],
      settings: {},
      restoreNotes: ["rice_files_replaced"],
      replacedFiles: ["a.css", "widgets/x/tile.tsx"],
      replacedDir: "/r/replaced",
    } as never),
  ).toEqual(["Your 2 files were kept as copies in /r/replaced"]);
});

test("after a restore that replaced files, the notice says where the copies are", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: {},
    restoreNotes: ["rice_files_replaced"],
    replacedFiles: ["a.css", "b.css"],
    replacedDir: "/r/replaced",
  };
  mount();
  fireEvent.click(await screen.findByText("Restore"));
  expect(await screen.findByText("Your 2 files were kept as copies in /r/replaced")).toBeTruthy();
});

test("the restore answer is stored as config without the note fields", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: {},
    restoreNotes: ["theme_incoming"],
    widgetsOff: ["w"],
    replacedFiles: ["a.css"],
    replacedDir: "/r/replaced",
    themeIncoming: true,
  };
  const client = mount();
  fireEvent.click(await screen.findByText("Restore"));
  await screen.findByText("Your backup is restored.");
  expect(client.getQueryData<unknown>(["config"])).toEqual({
    services: [],
    shortcuts: [],
    settings: {},
  });
});

test("a restore that brought a theme asks Use or Discard, and Use posts accept", async () => {
  restoreResponse = {
    services: [],
    shortcuts: [],
    settings: {},
    restoreNotes: ["theme_incoming"],
    themeIncoming: true,
  };
  // The daemon holds the theme once the restore has run.
  const get = globalThis.fetch;
  globalThis.fetch = mock(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith("/api/config/restore")) themeState = { ...themeState, incoming: true };
    return get(url, init);
  }) as unknown as typeof fetch;
  try {
    mount();
    fireEvent.click(await screen.findByText("Restore"));
    await screen.findByText("A theme came with this setup. Use it?");
    expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use" }));
    await waitFor(() => expect(themePosts).toEqual(["POST /api/theme/incoming/accept"]));
    await waitFor(() =>
      expect(screen.queryByText("A theme came with this setup. Use it?")).toBeNull(),
    );
  } finally {
    globalThis.fetch = get;
  }
});

test("a held theme shows the question on load, alone, and Discard posts discard", async () => {
  status = { ...offered, restore: null };
  themeState = { ...themeState, incoming: true };
  mount();
  await screen.findByText("A theme came with this setup. Use it?");
  expect(screen.queryByText("Your backup is restored.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  await waitFor(() => expect(themePosts).toEqual(["POST /api/theme/incoming/discard"]));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
});

test("no theme question when no theme is held", async () => {
  status = { ...offered, restore: null };
  mount();
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText("A theme came with this setup. Use it?")).toBeNull();
});
