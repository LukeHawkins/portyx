import { afterEach, beforeEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IconPicker } from "@web/components/ui/icon-picker";

const realFetch = globalThis.fetch;
let requests: string[] = [];

beforeEach(() => {
  requests = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requests.push(url);
    const set = new URL(url, "http://x").searchParams.get("set");
    const results =
      set === "si"
        ? [{ set: "si", name: "github", title: "GitHub", hex: "181717" }]
        : [{ set: "lucide", name: "SkipForward", title: "SkipForward" }];
    return Response.json({ set, query: "", total: results.length, results });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  cleanup();
});

function renderPicker(onEscape: () => void, icon = "lucide:Home") {
  render(
    // Stands in for the form dialog: any Escape reaching it would close the form.
    // biome-ignore lint/a11y/noStaticElementInteractions: stands in for the form dialog
    <div
      onKeyDown={(e) => {
        if (e.key === "Escape") onEscape();
      }}
    >
      <IconPicker icon={icon} onChange={() => {}} />
    </div>,
  );
}

test("the clear control is a sibling button, not nested in the trigger", () => {
  renderPicker(() => {});
  const clear = screen.getByRole("button", { name: "Clear icon" });
  expect(clear.closest("button:not([aria-label='Clear icon'])")).toBeNull();
  expect(clear.tagName).toBe("BUTTON");
});

test("tabs, grid items and search expose their state and a label", async () => {
  renderPicker(() => {}, "");
  fireEvent.click(screen.getByRole("button", { name: /Choose icon/ }));
  expect(screen.getByRole("button", { name: "Brands" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "Icons" }).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByLabelText("Search brands")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Icons" }));
  expect(screen.getByLabelText("Search icons")).toBeTruthy();
  await screen.findByRole("button", { name: "SkipForward" });
  const items = screen.getAllByRole("button").filter((b) => b.hasAttribute("title"));
  expect(items.length).toBeGreaterThan(0);
  for (const item of items) expect(item.getAttribute("aria-pressed")).toBe("false");
});

test("Escape closes only the picker, then a second Escape reaches the form", () => {
  let escapes = 0;
  renderPicker(() => escapes++, "");
  const trigger = screen.getByRole("button", { name: /Choose icon/ });
  fireEvent.click(trigger);
  const search = screen.getByLabelText("Search brands");
  fireEvent.keyDown(search, { key: "Escape" });
  expect(screen.queryByLabelText("Search brands")).toBeNull();
  expect(escapes).toBe(0);
  fireEvent.keyDown(trigger, { key: "Escape" });
  expect(escapes).toBe(1);
});

test("Escape from outside the picker (mouse-opened) still closes only the picker and refocuses the trigger", () => {
  let escapes = 0;
  renderPicker(() => escapes++, "");
  const trigger = screen.getByRole("button", { name: /Choose icon/ });
  fireEvent.click(trigger);
  // Safari does not focus a button on click: focus stays on the body.
  (document.activeElement as HTMLElement | null)?.blur();
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByLabelText("Search brands")).toBeNull();
  expect(escapes).toBe(0);
  expect(document.activeElement).toBe(trigger);
});

test("the picker searches through the daemon endpoint and renders served SVG URLs", async () => {
  let picked: unknown = null;
  render(
    <IconPicker
      onChange={(v) => {
        picked = v;
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Choose icon/ }));

  const brand = await screen.findByRole("button", { name: "GitHub" });
  expect(requests[0]).toStartWith("/api/icons/search?");
  expect(requests[0]).toContain("set=si");
  expect(brand.querySelector("img")?.getAttribute("src")).toBe(
    "/api/icons/v/l1.66.0-s16.24.1/si/github.svg",
  );

  fireEvent.click(screen.getByRole("button", { name: "Icons" }));
  const lucide = await screen.findByRole("button", { name: "SkipForward" });
  expect(requests.at(-1)).toContain("set=lucide");
  expect(lucide.querySelector("[data-icon-mask]")?.getAttribute("data-icon-mask")).toBe(
    "/api/icons/v/l1.66.0-s16.24.1/lucide/SkipForward.svg",
  );

  fireEvent.change(screen.getByLabelText("Search icons"), { target: { value: "skip" } });
  await waitFor(() => expect(requests.at(-1)).toContain("q=skip"));

  fireEvent.click(await screen.findByRole("button", { name: "SkipForward" }));
  expect(picked).toEqual({ icon: "lucide:SkipForward", iconUrl: null });
});

test("in Safari a pick inside a dialog lands: focus moving to the dialog keeps the picker open", async () => {
  let picked: unknown = null;
  render(
    <dialog open data-testid="form-dialog">
      <IconPicker
        onChange={(v) => {
          picked = v;
        }}
      />
    </dialog>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Choose icon/ }));
  const brand = await screen.findByRole("button", { name: "GitHub" });
  // Safari (WebKit) focuses the open dialog on the mouse down, before the click event.
  fireEvent.focusOut(screen.getByLabelText("Search brands"), {
    relatedTarget: screen.getByTestId("form-dialog"),
  });
  expect(screen.queryByLabelText("Search brands")).toBeTruthy();
  fireEvent.click(brand);
  expect(picked).toEqual({ icon: "si:github", iconUrl: null });
});

test("typing keeps the old results on screen while the new search loads", async () => {
  let release: (() => void) | null = null;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const q = new URL(String(input), "http://x").searchParams.get("q");
    if (q === "git") {
      await new Promise<void>((r) => {
        release = r;
      });
      return Response.json({
        results: [{ set: "si", name: "gitlab", title: "GitLab", hex: "fc6d26" }],
      });
    }
    return Response.json({
      results: [{ set: "si", name: "github", title: "GitHub", hex: "181717" }],
    });
  }) as typeof fetch;

  renderPicker(() => {}, "");
  fireEvent.click(screen.getByRole("button", { name: /Choose icon/ }));
  await screen.findByRole("button", { name: "GitHub" });

  fireEvent.change(screen.getByLabelText("Search brands"), { target: { value: "git" } });
  await waitFor(() => expect(release).not.toBeNull());
  // The new search is in flight: the old grid is still there and no loading text shows.
  expect(screen.getByRole("button", { name: "GitHub" })).toBeTruthy();
  expect(screen.queryByText("Loading…")).toBeNull();

  (release as unknown as () => void)();
  await screen.findByRole("button", { name: "GitLab" });
  expect(screen.queryByRole("button", { name: "GitHub" })).toBeNull();
});

test("switching tab clears the grid so the other catalog never shows stale icons", async () => {
  renderPicker(() => {}, "");
  fireEvent.click(screen.getByRole("button", { name: /Choose icon/ }));
  await screen.findByRole("button", { name: "GitHub" });
  fireEvent.click(screen.getByRole("button", { name: "Icons" }));
  expect(screen.queryByRole("button", { name: "GitHub" })).toBeNull();
  await screen.findByRole("button", { name: "SkipForward" });
});
