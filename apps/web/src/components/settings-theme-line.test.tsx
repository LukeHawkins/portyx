import { afterEach, expect, spyOn, test } from "bun:test";
import type { ThemeState } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ThemeLine, ThemeLineView } from "@web/components/settings-theme-line";

afterEach(cleanup);

const base: ThemeState = {
  path: "/Users/u/.config/portyx/theme.css",
  exists: true,
  version: "a",
  error: null,
};

test("shows active and hides the path until asked", () => {
  render(<ThemeLineView state={base} />);
  expect(screen.getByText(/Custom theme: active/)).toBeTruthy();
  expect(screen.queryByText(base.path)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show file location" }));
  expect(screen.getByText(base.path)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide file location" }));
  expect(screen.queryByText(base.path)).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("shows none when there is no file", () => {
  render(<ThemeLineView state={{ ...base, exists: false, version: null }} />);
  expect(
    screen.getByText(/Custom theme: none\. Add a theme\.css to restyle portyx\./),
  ).toBeTruthy();
});

test("shows the error", () => {
  render(
    <ThemeLineView
      state={{ ...base, exists: false, version: null, error: "File is too large." }}
    />,
  );
  expect(screen.getByRole("alert").textContent).toBe("File is too large.");
});

test("Open folder posts to the reveal route", async () => {
  const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(null, { status: 204 }),
  );
  try {
    render(<ThemeLineView state={base} />);
    fireEvent.click(screen.getByRole("button", { name: "Open folder" }));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/theme/reveal");
    expect(init.method).toBe("POST");
    expect(screen.queryByRole("alert")).toBeNull();
  } finally {
    fetchSpy.mockRestore();
  }
});

test("Open folder shows an inline error when the call fails", async () => {
  const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify({ error: "could not open the theme folder" }), { status: 500 }),
  );
  try {
    render(<ThemeLineView state={base} />);
    fireEvent.click(screen.getByRole("button", { name: "Open folder" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("could not open the theme folder"),
    );
  } finally {
    fetchSpy.mockRestore();
  }
});

function mountLine(state: ThemeState) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["theme"], state);
  render(
    <QueryClientProvider client={client}>
      <ThemeLine />
    </QueryClientProvider>,
  );
}

test("the theme line offers Use and Discard while a theme is held", async () => {
  // The daemon holds the theme until accept runs.
  let held = true;
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (url: string) => {
    if (String(url).endsWith("/accept")) held = false;
    return Response.json({ ...base, incoming: held });
  }) as unknown as typeof fetch);
  try {
    mountLine({ ...base, incoming: true });
    expect(screen.getByText("A theme came with this setup. Use it?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use" }));
    await waitFor(() =>
      expect(fetchSpy.mock.calls.map((c) => String(c[0]))).toContain("/api/theme/incoming/accept"),
    );
    const accept = fetchSpy.mock.calls.find((c) => String(c[0]).endsWith("/accept"));
    expect((accept?.[1] as RequestInit).method).toBe("POST");
    await waitFor(() => expect(screen.queryByText(/A theme came with this setup/)).toBeNull());
  } finally {
    fetchSpy.mockRestore();
  }
});

test("the theme line shows no question when no theme is held", () => {
  mountLine(base);
  expect(screen.queryByText(/A theme came with this setup/)).toBeNull();
  expect(screen.getByText(/Custom theme: active/)).toBeTruthy();
});

test("a failed Use shows the daemon error and keeps the buttons", async () => {
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (url: string) =>
    String(url).includes("/incoming/")
      ? Response.json({ error: "Nothing to accept.", code: "no_incoming_theme" }, { status: 404 })
      : Response.json({ ...base, incoming: true })) as unknown as typeof fetch);
  try {
    mountLine({ ...base, incoming: true });
    fireEvent.click(screen.getByRole("button", { name: "Use" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Nothing to accept."));
    expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();
  } finally {
    fetchSpy.mockRestore();
  }
});

for (const code of ["incoming_is_link", "replaced_unusable", "theme_is_link"]) {
  test(`a 409 ${code} on Use shows its error under the buttons, keeps the prompt and Discard still works`, async () => {
    let held = true;
    const posts: string[] = [];
    const fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (
      url: string,
      init?: RequestInit,
    ) => {
      if (init?.method === "POST") posts.push(String(url));
      if (String(url).endsWith("/accept")) {
        return Response.json({ error: `The daemon refused (${code}).`, code }, { status: 409 });
      }
      if (String(url).endsWith("/discard")) held = false;
      return Response.json({ ...base, incoming: held });
    }) as unknown as typeof fetch);
    try {
      mountLine({ ...base, incoming: true });
      fireEvent.click(screen.getByRole("button", { name: "Use" }));
      await waitFor(() =>
        expect(screen.getByRole("alert").textContent).toBe(`The daemon refused (${code}).`),
      );
      // The prompt stays, with both buttons.
      expect(screen.getByText("A theme came with this setup. Use it?")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Use" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Discard" }));
      await waitFor(() => expect(posts).toContain("/api/theme/incoming/discard"));
      await waitFor(() => expect(screen.queryByText(/A theme came with this setup/)).toBeNull());
    } finally {
      fetchSpy.mockRestore();
    }
  });
}

test("a failed Discard after a failed Use shows the Discard error, not the old one", async () => {
  const fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (url: string) => {
    if (String(url).endsWith("/accept")) {
      return Response.json({ error: "Use refused.", code: "incoming_is_link" }, { status: 409 });
    }
    if (String(url).endsWith("/discard")) {
      return Response.json({ error: "Discard failed.", code: "x" }, { status: 500 });
    }
    return Response.json({ ...base, incoming: true });
  }) as unknown as typeof fetch);
  try {
    mountLine({ ...base, incoming: true });
    fireEvent.click(screen.getByRole("button", { name: "Use" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Use refused."));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Discard failed."));
  } finally {
    fetchSpy.mockRestore();
  }
});
