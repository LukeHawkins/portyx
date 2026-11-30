import { afterAll, afterEach, beforeAll, expect, mock, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SettingsDialog } from "@web/components/settings-dialog";

afterEach(cleanup);

// Stub fetch so wallpaper queries don't throw; we spy on PATCH calls.
const fetchStub = mock((url: string, _opts?: RequestInit) => {
  if (String(url).endsWith("/api/wallpapers")) {
    return Promise.resolve(
      new Response(JSON.stringify({ dir: null, wallpapers: [], error: null }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  }
  return Promise.resolve(
    new Response(JSON.stringify(defaultConfig), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
});
const origFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = fetchStub as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = origFetch;
});

const defaultConfig: PortyxConfig = {
  services: [],
  shortcuts: [],
  settings: {
    theme: "dark",
    showShortcutLabels: true,
    showClockSweep: true,
    accentColor: null,
    backupDir: null,
    displayName: "testuser",
    wallpaper: null,
    wallpapersDir: null,
    background: { mode: "gradient", gradient: "midnight", color: "#0b0d12" },
    location: { lat: 51.5074, lon: -0.1278, label: "London" },
    intervals: { services: 5000, nowPlaying: 2000, weather: 900000 },
    gateway: { baseUrl: "http://localhost:8787" },
    overlayOpacity: 1,
    searchHistory: true,
    tabPriority: ["search", "quick-launch", "shortcuts"],
  },
};

function renderDialog(onClose = () => {}, config = defaultConfig) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<PortyxConfig>(["config"], config);
  render(
    <QueryClientProvider client={queryClient}>
      <SettingsDialog onClose={onClose} />
    </QueryClientProvider>,
  );
  return queryClient;
}

test("renders all settings sections with a close button", () => {
  renderDialog();
  expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
  expect(screen.getByLabelText("Close settings")).toBeTruthy();
  expect(screen.getByText("Background")).toBeTruthy();
  expect(screen.getByText(/Weather Location/i)).toBeTruthy();
  // Intervals + Gateway are inside the collapsed Advanced accordion.
  expect(screen.getByText(/Advanced/i)).toBeTruthy();
});

test("location form is pre-filled from config", () => {
  renderDialog();
  const labelInput = screen.getByLabelText<HTMLInputElement>("Label");
  const latInput = screen.getByLabelText<HTMLInputElement>("Latitude");
  const lonInput = screen.getByLabelText<HTMLInputElement>("Longitude");
  expect(labelInput.value).toBe("London");
  expect(latInput.value).toBe("51.5074");
  expect(lonInput.value).toBe("-0.1278");
});

function openAdvanced() {
  fireEvent.click(screen.getByText(/Advanced/i));
}

test("intervals form shows values in seconds from config", () => {
  renderDialog();
  openAdvanced();
  const svcInput = screen.getByLabelText<HTMLInputElement>("Services (s)");
  const npInput = screen.getByLabelText<HTMLInputElement>("Now Playing (s)");
  const wxInput = screen.getByLabelText<HTMLInputElement>("Weather (s)");
  // Config stores ms, form shows seconds.
  expect(svcInput.value).toBe("5");
  expect(npInput.value).toBe("2");
  expect(wxInput.value).toBe("900");
});

test("gateway form is pre-filled from config", () => {
  renderDialog();
  openAdvanced();
  const urlInput = screen.getByLabelText<HTMLInputElement>("Base URL");
  expect(urlInput.value).toBe("http://localhost:8787");
});

test("close button calls onClose", () => {
  const onClose = mock(() => {});
  renderDialog(onClose);
  fireEvent.click(screen.getByLabelText("Close settings"));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("Escape key calls onClose", () => {
  const onClose = mock(() => {});
  renderDialog(onClose);
  // Escape on a native modal dialog fires `cancel` on the dialog.
  fireEvent(
    screen.getByRole("dialog", { name: "Settings" }),
    new Event("cancel", { cancelable: true }),
  );
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("location form rejects non-numeric lat — no PATCH is sent", () => {
  fetchStub.mockClear();
  renderDialog();

  const latInput = screen.getByLabelText<HTMLInputElement>("Latitude");
  fireEvent.change(latInput, { target: { value: "not-a-number" } });
  const form = latInput.closest("form");
  expect(form).toBeTruthy();
  fireEvent.submit(form as HTMLFormElement);

  const patchCalls = fetchStub.mock.calls.filter(
    ([, opts]) => (opts as RequestInit | undefined)?.method === "PATCH",
  );
  expect(patchCalls).toHaveLength(0);
});

test("intervals form rejects below-floor values — no PATCH is sent", () => {
  fetchStub.mockClear();
  renderDialog();
  openAdvanced();

  const svcInput = screen.getByLabelText<HTMLInputElement>("Services (s)");
  // 0.5s = 500ms, below the 1s floor.
  fireEvent.change(svcInput, { target: { value: "0.5" } });
  const form = svcInput.closest("form");
  expect(form).toBeTruthy();
  fireEvent.submit(form as HTMLFormElement);

  const patchCalls = fetchStub.mock.calls.filter(
    ([, opts]) => (opts as RequestInit | undefined)?.method === "PATCH",
  );
  expect(patchCalls).toHaveLength(0);
});

test("intervals form rejects above-ceiling hot-loop values — no PATCH is sent", () => {
  fetchStub.mockClear();
  renderDialog();
  openAdvanced();

  const npInput = screen.getByLabelText<HTMLInputElement>("Now Playing (s)");
  // 600s = 10min, above the 5min (300s) ceiling for the hot loops.
  fireEvent.change(npInput, { target: { value: "600" } });
  const form = npInput.closest("form");
  fireEvent.submit(form as HTMLFormElement);

  const patchCalls = fetchStub.mock.calls.filter(
    ([, opts]) => (opts as RequestInit | undefined)?.method === "PATCH",
  );
  expect(patchCalls).toHaveLength(0);
});

// ---- Save button rule: enabled only for a changed, valid value with no save in flight ----

function weatherSave() {
  const form = screen.getByLabelText("Latitude").closest("form") as HTMLFormElement;
  return {
    form,
    button: within(form).getByRole("button", { name: /^Sav/ }) as HTMLButtonElement,
  };
}
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const patchCalls = () =>
  fetchStub.mock.calls.filter(([, o]) => (o as RequestInit | undefined)?.method === "PATCH");

test("weather Save is disabled when nothing changed, and Enter sends nothing", () => {
  fetchStub.mockClear();
  renderDialog();
  const { form, button } = weatherSave();
  expect(button.disabled).toBe(true);
  fireEvent.submit(form);
  expect(patchCalls()).toHaveLength(0);
});

test("weather Save is enabled after a change", () => {
  renderDialog();
  change("Label", "Paris");
  expect(weatherSave().button.disabled).toBe(false);
});

test("weather Save disables again when the saved value is typed back", () => {
  renderDialog();
  change("Label", "Paris");
  change("Label", "London");
  expect(weatherSave().button.disabled).toBe(true);
});

test("weather Save treats 51.50740 as the saved 51.5074 (normalised numbers)", () => {
  renderDialog();
  change("Latitude", " 51.50740 ");
  expect(weatherSave().button.disabled).toBe(true);
});

test("weather Save is disabled for an invalid value", () => {
  fetchStub.mockClear();
  renderDialog();
  change("Latitude", "abc");
  const { form, button } = weatherSave();
  expect(button.disabled).toBe(true);
  fireEvent.submit(form);
  change("Latitude", "");
  expect(weatherSave().button.disabled).toBe(true);
  change("Latitude", "51.5074");
  change("Label", "   ");
  expect(weatherSave().button.disabled).toBe(true);
  expect(patchCalls()).toHaveLength(0);
});

test("weather Save is disabled while the PATCH is pending, then matches the saved value", async () => {
  let finish: (r: Response) => void = () => {};
  const saved = {
    ...defaultConfig,
    settings: { ...defaultConfig.settings, location: { lat: 48.85, lon: 2.35, label: "Paris" } },
  };
  const orig = fetchStub.getMockImplementation();
  fetchStub.mockImplementation((url: string, opts?: RequestInit) => {
    if (opts?.method === "PATCH") return new Promise<Response>((r) => (finish = r));
    return (orig as (u: string, o?: RequestInit) => Promise<Response>)(url, opts);
  });
  renderDialog();
  change("Label", "Paris");
  change("Latitude", "48.85");
  change("Longitude", "2.35");
  const { form } = weatherSave();
  expect(weatherSave().button.disabled).toBe(false);
  fireEvent.submit(form);
  await waitFor(() => expect(weatherSave().button.disabled).toBe(true));
  expect(weatherSave().button.textContent).toBe("Saving…");
  fireEvent.submit(form);
  expect(patchCalls()).toHaveLength(1);
  finish(
    new Response(JSON.stringify(saved), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  await waitFor(() => expect(weatherSave().button.textContent).toBe("Save"));
  expect(weatherSave().button.disabled).toBe(true);
  fetchStub.mockImplementation(orig as never);
});

test("Advanced disclosure reports aria-expanded", () => {
  renderDialog();
  const toggle = screen.getByText(/Advanced/i).closest("button") as HTMLButtonElement;
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
});

test("an invalid latitude shows validation text next to the form", () => {
  renderDialog();
  fireEvent.change(screen.getByLabelText("Latitude"), { target: { value: "abc" } });
  expect(screen.getByText("Latitude and longitude must be numbers.")).toBeTruthy();
});

test("an invalid gateway URL shows validation text", () => {
  renderDialog();
  openAdvanced();
  fireEvent.change(screen.getByLabelText("Base URL"), { target: { value: "not a url" } });
  expect(screen.getByText(/Enter a full URL/)).toBeTruthy();
});

test("the overlay slider announces a percentage, not the raw 0 to 2 value", () => {
  renderDialog();
  const slider = screen.getByLabelText("Overlay dimming");
  expect(slider.getAttribute("aria-valuetext")).toBe("100%");
});

test("About is the last section, with the 3 links", () => {
  renderDialog();
  const about = screen.getByTestId("settings-about");
  expect(within(about).getByText("About")).toBeTruthy();
  expect(about.textContent).toContain("Your homepage, made by asking.");
  const hrefs = within(about)
    .getAllByRole("link")
    .map((a) => a.getAttribute("href"));
  expect(hrefs).toEqual([
    "https://lukehawkins.eu",
    "https://github.com/LukeHawkins/portyx",
    "https://github.com/LukeHawkins/portyx/blob/main/LICENSE",
  ]);
  // Last section: nothing but the dialog footer text follows it.
  const dlg = screen.getByRole("dialog", { name: "Settings" });
  const sections = dlg.querySelectorAll("[data-testid], .border-t");
  expect(sections[sections.length - 1]).toBe(about.querySelector(".border-t") ?? about);
});
