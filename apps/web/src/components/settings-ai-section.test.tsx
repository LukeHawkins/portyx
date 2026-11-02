import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import type { AiStatus, PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AiBackendSection } from "@web/components/settings-ai-section";
import { ShortcutForm } from "@web/components/tiles/shortcuts-tile";
import { setAiAvailableOverride } from "@web/lib/use-ai-available";

const origFetch = globalThis.fetch;
let tokenSet = false;
let putDelay = 0;
const puts: unknown[] = [];

// A tiny fake daemon: GET status reflects the stored token, PUT stores or removes it.
const fetchMock = mock(async (url: string, init?: RequestInit) => {
  if (String(url) === "/api/ai/token" && init?.method === "PUT") {
    const body = JSON.parse(String(init.body)) as { token: string | null };
    puts.push(body);
    if (putDelay) await new Promise((r) => setTimeout(r, putDelay));
    tokenSet = body.token !== null;
    return new Response(null, { status: 204 });
  }
  if (String(url) === "/api/ai/status") {
    const status: AiStatus = { available: tokenSet, tokenSet, baseUrl: "" };
    return Response.json(status);
  }
  return Response.json({ apps: [] });
});

beforeEach(() => {
  tokenSet = false;
  putDelay = 0;
  puts.length = 0;
  fetchMock.mockClear();
  setAiAvailableOverride(null);
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = origFetch;
  setAiAvailableOverride(null);
  cleanup();
});

const config = { settings: { gateway: { baseUrl: "http://localhost:8787" } } } as PortyxConfig;

function renderSection(withForm = false) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData(["config"], { settings: {} });
  queryClient.setQueryData(["apps"], { apps: [] });
  render(
    <QueryClientProvider client={queryClient}>
      <AiBackendSection configData={config} onPatch={() => {}} pending={false} />
      {withForm && <ShortcutForm busy={false} existingCategories={[]} onSubmit={() => {}} />}
    </QueryClientProvider>,
  );
  return queryClient;
}

const tokenInput = () => screen.getByLabelText<HTMLInputElement>("Token");

test("the token field is a password input, empty, and the base URL is pre-filled", async () => {
  tokenSet = true;
  renderSection();
  expect(tokenInput().type).toBe("password");
  expect(tokenInput().value).toBe("");
  expect(screen.getByLabelText<HTMLInputElement>("Base URL").value).toBe("http://localhost:8787");
  await screen.findByText("Connected: a token is stored");
  // Still empty after the status shows a stored token: the token is never rendered back.
  expect(tokenInput().value).toBe("");
});

test("the status line follows ai-status", async () => {
  renderSection();
  await screen.findByText("Not connected");
});

test("Save is gated on a typed token and sends it through PUT", async () => {
  renderSection();
  await screen.findByText("Not connected");
  const saveButtons = screen.getAllByRole("button", { name: "Save" }) as HTMLButtonElement[];
  const tokenSave = saveButtons[1] as HTMLButtonElement;
  expect(tokenSave.disabled).toBe(true);
  fireEvent.change(tokenInput(), { target: { value: "  sk-secret  " } });
  expect(tokenSave.disabled).toBe(false);
  fireEvent.click(tokenSave);
  await waitFor(() => expect(puts).toEqual([{ token: "sk-secret" }]));
  // After a save the field is cleared and the status updates.
  await screen.findByText("Connected: a token is stored");
  expect(tokenInput().value).toBe("");
  expect(document.body.innerHTML).not.toContain("sk-secret");
});

test("Remove token sends null and the status flips", async () => {
  tokenSet = true;
  renderSection();
  await screen.findByText("Connected: a token is stored");
  fireEvent.click(screen.getByRole("button", { name: "Remove token" }));
  await waitFor(() => expect(puts).toEqual([{ token: null }]));
  await screen.findByText("Not connected");
  expect(screen.queryByRole("button", { name: "Remove token" })).toBeNull();
});

test("saving a token makes the Tool kind appear in the shortcut form at once", async () => {
  renderSection(true);
  await screen.findByText("Not connected");
  expect(screen.queryByRole("button", { name: "Tool" })).toBeNull();
  fireEvent.change(tokenInput(), { target: { value: "tok" } });
  fireEvent.click((screen.getAllByRole("button", { name: "Save" }) as HTMLButtonElement[])[1]);
  await waitFor(() => expect(screen.getByRole("button", { name: "Tool" })).toBeTruthy());
});

test("removing the token hides the Tool kind at once", async () => {
  tokenSet = true;
  renderSection(true);
  await waitFor(() => expect(screen.getByRole("button", { name: "Tool" })).toBeTruthy());
  fireEvent.click(screen.getByRole("button", { name: "Remove token" }));
  await screen.findByText("Not connected");
  await waitFor(() => expect(screen.queryByRole("button", { name: "Tool" })).toBeNull());
});

test("Remove token stays focusable while the request runs and ignores a second press", async () => {
  tokenSet = true;
  putDelay = 80;
  renderSection();
  await screen.findByText("Connected: a token is stored");
  const remove = screen.getByRole("button", { name: "Remove token" });
  remove.focus();
  fireEvent.click(remove);
  await waitFor(() => expect(remove.getAttribute("aria-disabled")).toBe("true"));
  expect(remove.hasAttribute("disabled")).toBe(false);
  expect(document.activeElement).toBe(remove);
  fireEvent.click(remove);
  await screen.findByText("Not connected");
  expect(puts).toEqual([{ token: null }]);
});
