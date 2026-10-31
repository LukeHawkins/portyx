import { afterEach, expect, test } from "bun:test";
import type { ServicesResponse } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { ServicesTile } from "@web/components/tiles/services-tile";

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

  expect(screen.getByLabelText("Unpin")).toBeTruthy();
  expect(screen.getByLabelText("Rename")).toBeTruthy();
  expect(screen.getByLabelText("Pin")).toBeTruthy();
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
  for (const label of ["Pin a service by port", "Rename", "Set group", "Unpin", "Pin"]) {
    expect(screen.getByLabelText(label).tabIndex).toBe(2);
  }
});

test("with services not listed, every control is reachable in page order (0, not -1)", () => {
  renderWith(rows, { tabPriority: ["search"] });
  for (const label of ["Pin a service by port", "Rename", "Set group", "Unpin", "Pin"]) {
    expect(screen.getByLabelText(label).tabIndex).toBe(0);
  }
});
