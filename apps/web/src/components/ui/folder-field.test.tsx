import { afterEach, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FolderField } from "@web/components/ui/folder-field";

afterEach(cleanup);

function mount(value: string | null = "/old", validate?: (p: string | null) => string | null) {
  const saves: Array<string | null> = [];
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <FolderField
        id="f"
        label="Folder"
        value={value}
        validate={validate}
        onSave={(p) => saves.push(p)}
      />
    </QueryClientProvider>,
  );
  return saves;
}

function stubFetch(res: () => Response) {
  const orig = globalThis.fetch;
  globalThis.fetch = mock(() => Promise.resolve(res())) as never;
  return () => {
    globalThis.fetch = orig;
  };
}
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

test("Choose… fills the field and saves the chosen folder", async () => {
  const restore = stubFetch(() => json({ path: "/new" }));
  const saves = mount();
  fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
  await waitFor(() => expect(saves).toEqual(["/new"]));
  expect(screen.getByLabelText<HTMLInputElement>("Folder").value).toBe("/new");
  restore();
});

test("Choose… cancelled does nothing", async () => {
  const restore = stubFetch(() => json({ path: null }));
  const saves = mount();
  fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
  await new Promise((r) => setTimeout(r, 50));
  expect(saves).toEqual([]);
  expect(screen.getByLabelText<HTMLInputElement>("Folder").value).toBe("/old");
  restore();
});

test("Choose… error shows inline and keeps the field", async () => {
  const restore = stubFetch(
    () => new Response(JSON.stringify({ error: "dialog failed", code: "x" }), { status: 500 }),
  );
  const saves = mount();
  fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
  await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  expect(saves).toEqual([]);
  expect(screen.getByLabelText<HTMLInputElement>("Folder").value).toBe("/old");
  restore();
});

test("an empty field saves null", () => {
  const saves = mount();
  const input = screen.getByLabelText<HTMLInputElement>("Folder");
  fireEvent.change(input, { target: { value: "  " } });
  fireEvent.submit(input);
  expect(saves).toEqual([null]);
});

test("a typed path saves trimmed on submit", () => {
  const saves = mount(null);
  const input = screen.getByLabelText<HTMLInputElement>("Folder");
  fireEvent.change(input, { target: { value: " /x " } });
  fireEvent.submit(input);
  expect(saves).toEqual(["/x"]);
});

test("validate blocks the save and shows its error", () => {
  const saves = mount(null, (p) => (p ? "bad path" : null));
  const input = screen.getByLabelText<HTMLInputElement>("Folder");
  fireEvent.change(input, { target: { value: "x" } });
  fireEvent.submit(input);
  expect(saves).toEqual([]);
  expect(screen.getByRole("alert").textContent).toBe("bad path");
});
