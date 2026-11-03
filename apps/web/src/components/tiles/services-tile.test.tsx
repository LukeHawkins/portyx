import { afterEach, expect, test } from "bun:test";
import type { ServicesResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  ServiceRow,
  ServicesTile,
  serviceRowPropsEqual,
} from "@web/components/tiles/services-tile";
import { useUiStore } from "@web/store/ui";

// RTL's auto-cleanup doesn't fire under bun:test, so unmount between tests
// ourselves — otherwise each render's rows pile up in the shared DOM and
// queries like `getByLabelText("Pin")` match leftovers from earlier cases.
afterEach(cleanup);

function renderWith(
  services: ServicesResponse["services"],
  extraSettings: Record<string, unknown> = {},
) {
  const queryClient = new QueryClient({
    // staleTime keeps the seeded snapshot from triggering a background fetch.
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<ServicesResponse>(["services"], { services });
  queryClient.setQueryData(["config"], { settings: extraSettings });
  render(
    <QueryClientProvider client={queryClient}>
      <ServicesTile />
    </QueryClientProvider>,
  );
}

test("renders rows with name, port, status, and an online count", () => {
  renderWith([
    { port: 8080, name: "Pinned Down", online: false, pinned: true, autoDiscovered: false },
    { port: 3000, name: "Vite", online: true, pinned: false, autoDiscovered: true },
  ]);

  expect(screen.getByText("Pinned Down")).toBeTruthy();
  expect(screen.getByText(":8080")).toBeTruthy();
  expect(screen.getByText("Vite")).toBeTruthy();
  expect(screen.getByText(":3000")).toBeTruthy();

  // One of two services is online.
  expect(screen.getByText(/1\s*\/\s*2/)).toBeTruthy();
  expect(screen.getByText("Online")).toBeTruthy();
  expect(screen.getByText("Offline")).toBeTruthy();
});

test("offers unpin on pinned rows and pin on unpinned rows", () => {
  renderWith([
    { port: 8080, name: "Pinned", online: true, pinned: true, autoDiscovered: true },
    { port: 3000, name: "Discovered", online: true, pinned: false, autoDiscovered: true },
  ]);

  expect(screen.getByLabelText("Unpin Pinned")).toBeTruthy();
  expect(screen.getByLabelText("Rename Pinned")).toBeTruthy();
  expect(screen.getByLabelText("Pin Discovered")).toBeTruthy();
});

test("shows the empty state when nothing is listening", () => {
  renderWith([]);
  expect(screen.getByText(/Nothing listening/)).toBeTruthy();
});

const rows: ServicesResponse["services"] = [
  { port: 8080, name: "Pinned", online: true, pinned: true, autoDiscovered: true },
  { port: 3000, name: "Discovered", online: true, pinned: false, autoDiscovered: true },
];

test("controls take their Tab slot from settings.tabPriority", () => {
  renderWith(rows, { tabPriority: ["search", "services"] });
  for (const label of [
    "Pin a service by port",
    "Rename Pinned",
    "Set group for Pinned",
    "Unpin Pinned",
    "Pin Discovered",
  ]) {
    expect(screen.getByLabelText(label).tabIndex).toBe(2);
  }
});

test("with services not listed, every control is reachable in page order (0, not -1)", () => {
  renderWith(rows, { tabPriority: ["search"] });
  for (const label of [
    "Pin a service by port",
    "Rename Pinned",
    "Set group for Pinned",
    "Unpin Pinned",
    "Pin Discovered",
  ]) {
    expect(screen.getByLabelText(label).tabIndex).toBe(0);
  }
});

// --- web-server filter, accessible names, memo, pin form ---

const mixed: ServicesResponse["services"] = [
  { port: 3000, name: "Vite dev", online: true, pinned: false, autoDiscovered: true, http: true },
  { port: 5432, name: "Postgres", online: true, pinned: false, autoDiscovered: true, http: false },
  { port: 9000, name: "Mine", online: true, pinned: true, autoDiscovered: true, http: false },
];

test("by default only web servers and pins show; Show all ports reveals the rest and is remembered", () => {
  localStorage.removeItem("portyx.showAllPorts");
  renderWith(mixed);
  expect(screen.getByText("Vite dev")).toBeTruthy();
  expect(screen.getByText("Mine")).toBeTruthy();
  expect(screen.queryByText("Postgres")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show all ports" }));
  expect(screen.getByText("Postgres")).toBeTruthy();
  expect(localStorage.getItem("portyx.showAllPorts")).toBe("1");
  cleanup();
  renderWith(mixed);
  expect(screen.getByText("Postgres")).toBeTruthy();
  localStorage.removeItem("portyx.showAllPorts");
});

test("row buttons name their service and the port link says what it opens", () => {
  localStorage.removeItem("portyx.showAllPorts");
  renderWith(mixed);
  expect(screen.getByLabelText("Pin Vite dev")).toBeTruthy();
  expect(screen.getByLabelText("Rename Mine")).toBeTruthy();
  const link = screen.getByLabelText("Open Vite dev (port 3000)");
  expect(link.getAttribute("href")).toBe("http://localhost:3000");
});

test("ServiceRow is memoised", () => {
  expect((ServiceRow as unknown as { $$typeof: symbol }).$$typeof).toBe(Symbol.for("react.memo"));
});

test("an invalid port shows an inline alert and keeps the pin form open", () => {
  renderWith([]);
  fireEvent.click(screen.getByLabelText("Pin a service by port"));
  fireEvent.change(screen.getByLabelText("Port"), { target: { value: "99999" } });
  fireEvent.submit(screen.getByLabelText("Port").closest("form") as HTMLFormElement);
  expect(screen.getByRole("alert").textContent).toContain("1 to 65535");
  expect(screen.getByLabelText("Port")).toBeTruthy();
});

test("rows compare by value: a new but equal service object does not re-render, a changed field does", () => {
  const noop = () => {};
  const base = {
    busy: false,
    connected: true,
    existingGroups: ["a"],
    onPin: noop,
    onUnpin: noop,
    onRename: noop,
    onGroup: noop,
  };
  const svc = { port: 3000, name: "Vite", online: true, pinned: false, autoDiscovered: true };
  const a = { ...base, service: svc };
  expect(serviceRowPropsEqual(a, { ...base, existingGroups: ["a"], service: { ...svc } })).toBe(
    true,
  );
  expect(serviceRowPropsEqual(a, { ...base, service: { ...svc, online: false } })).toBe(false);
  expect(serviceRowPropsEqual(a, { ...base, service: { ...svc, name: "Vite 2" } })).toBe(false);
  expect(serviceRowPropsEqual(a, { ...base, connected: false, service: svc })).toBe(false);
});

test("while the live feed is disconnected the status reads Unknown, not Online", () => {
  useUiStore.setState({ connected: false });
  try {
    renderWith([{ port: 3000, name: "Vite", online: true, pinned: false, autoDiscovered: true }]);
    expect(screen.getByText("Unknown")).toBeTruthy();
    expect(screen.queryByText("Online")).toBeNull();
  } finally {
    useUiStore.setState({ connected: true });
  }
});
