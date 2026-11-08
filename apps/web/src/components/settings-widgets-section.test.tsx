import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import type { WidgetsResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SettingsWidgetsSection } from "@web/components/settings-widgets-section";

afterEach(cleanup);

let calls: { method: string; url: string; body?: unknown }[] = [];
let disabledOnDaemon: string[] = [];
const origFetch = globalThis.fetch;

beforeAll(() => {
  globalThis.fetch = mock((url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (method === "PATCH") {
      disabledOnDaemon = (JSON.parse(String(init?.body)) as { disabledWidgets: string[] })
        .disabledWidgets;
    }
    if (url === "/api/widgets") return Promise.resolve(new Response(JSON.stringify(response)));
    return Promise.resolve(
      new Response(JSON.stringify({ settings: { disabledWidgets: disabledOnDaemon } })),
    );
  }) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = origFetch;
});
beforeEach(() => {
  calls = [];
  disabledOnDaemon = [];
});

const patches = () => calls.filter((c) => c.method === "PATCH");

const response: WidgetsResponse = {
  dir: "/Users/me/.config/portyx/widgets",
  widgets: [
    {
      id: "btc",
      manifest: { title: "Bitcoin" },
      enabled: true,
      moduleUrl: "/widgets/btc.js?v=1",
      error: null,
    },
    {
      id: "news",
      manifest: { title: "News" },
      enabled: false,
      moduleUrl: "/widgets/news.js?v=1",
      error: null,
    },
    {
      id: "oops",
      manifest: null,
      enabled: true,
      moduleUrl: null,
      error: "widget.json is missing.",
    },
  ],
};

function setup(widgets: WidgetsResponse | null, disabled: string[] = []) {
  disabledOnDaemon = disabled;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(["config"], { settings: { disabledWidgets: disabled } });
  if (widgets) client.setQueryData(["widgets"], widgets);
  render(
    <QueryClientProvider client={client}>
      <SettingsWidgetsSection />
    </QueryClientProvider>,
  );
  return client;
}

test("lists each widget with its title, id, switch state, error line and the folder", () => {
  setup(response, ["news"]);
  expect(screen.getByRole("button", { name: "Bitcoin" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "News" }).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByText("btc")).toBeTruthy();
  expect(screen.getByText("widget.json is missing.")).toBeTruthy();
  // A widget with no manifest is named by its id.
  expect(screen.getByRole("button", { name: "oops" })).toBeTruthy();
  expect(screen.getByText("/Users/me/.config/portyx/widgets")).toBeTruthy();
  expect(screen.getByText(/make me a tile that/)).toBeTruthy();
  expect(screen.getByText("portyx widget new <id>")).toBeTruthy();
});

test("switching a widget off PATCHes disabledWidgets with its id added", async () => {
  setup(response, ["news"]);
  fireEvent.click(screen.getByRole("button", { name: "Bitcoin" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0]?.url).toBe("/api/config");
  expect(patches()[0]?.body).toEqual({ disabledWidgets: ["news", "btc"] });
});

test("switching a widget on PATCHes disabledWidgets with its id removed", async () => {
  setup(response, ["news", "btc"]);
  fireEvent.click(screen.getByRole("button", { name: "News" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0]?.body).toEqual({ disabledWidgets: ["btc"] });
});

test("a switch keeps ids the list does not show yet: an import's config arrives before its widgets", async () => {
  // "imported" is in the saved config but not in the widget list (yet): it must stay switched off.
  setup(response, ["news", "imported"]);
  fireEvent.click(screen.getByRole("button", { name: "Bitcoin" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0]?.body).toEqual({ disabledWidgets: ["news", "imported", "btc"] });
});

test("switching a widget on keeps ids the list does not show yet", async () => {
  setup(response, ["imported", "news", "btc"]);
  fireEvent.click(screen.getByRole("button", { name: "News" }));
  await waitFor(() => expect(patches()).toHaveLength(1));
  expect(patches()[0]?.body).toEqual({ disabledWidgets: ["imported", "btc"] });
});

test("after saving, the switch follows the answer and the widget list is refreshed", async () => {
  setup(response, []);
  fireEvent.click(screen.getByRole("button", { name: "Bitcoin" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Bitcoin" }).getAttribute("aria-pressed")).toBe(
      "false",
    ),
  );
  await waitFor(() =>
    expect(calls.some((c) => c.method === "GET" && c.url === "/api/widgets")).toBe(true),
  );
});

test("with no widgets it shows a short empty state with the hint", () => {
  setup({ dir: "/Users/me/.config/portyx/widgets", widgets: [] });
  expect(screen.getByText("No widgets yet.")).toBeTruthy();
  expect(screen.getByText(/make me a tile that/)).toBeTruthy();
  expect(screen.getByText("portyx widget new <id>")).toBeTruthy();
  expect(screen.queryAllByRole("button")).toHaveLength(0);
});

test("a failed save shows one plain error line", async () => {
  setup(response, []);
  const ok = globalThis.fetch;
  globalThis.fetch = mock(() =>
    Promise.resolve(new Response(JSON.stringify({ error: "nope", code: "bad" }), { status: 500 })),
  ) as unknown as typeof fetch;
  try {
    fireEvent.click(screen.getByRole("button", { name: "Bitcoin" }));
    await screen.findByRole("alert");
  } finally {
    globalThis.fetch = ok;
  }
});
