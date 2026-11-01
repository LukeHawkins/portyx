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

const saveBtn = () => screen.getByRole("button", { name: /^Sav/ }) as HTMLButtonElement;
const type = (v: string) =>
  fireEvent.change(screen.getByLabelText<HTMLInputElement>("Folder"), { target: { value: v } });

test("Save is disabled when unchanged, and Enter saves nothing", () => {
  const saves = mount("/old");
  expect(saveBtn().disabled).toBe(true);
  fireEvent.submit(screen.getByLabelText("Folder"));
  expect(saves).toEqual([]);
});

test("Save is enabled after a change and disables when the saved value is typed back", () => {
  mount("/old");
  type("/new");
  expect(saveBtn().disabled).toBe(false);
  type(" /old ");
  expect(saveBtn().disabled).toBe(true);
});

test("Save is disabled for an invalid path", () => {
  const saves = mount(null, (p) => (p ? "bad path" : null));
  type("x");
  expect(saveBtn().disabled).toBe(true);
  fireEvent.submit(screen.getByLabelText("Folder"));
  expect(saves).toEqual([]);
});

test("Save is disabled while the caller's save is pending", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FolderField id="f" label="Folder" value="/old" pending onSave={() => {}} />
    </QueryClientProvider>,
  );
  type("/new");
  expect(saveBtn().disabled).toBe(true);
  expect(saveBtn().textContent).toBe("Saving…");
});

test("Save blocks a repeat of the path just sent", () => {
  const saves = mount("/old");
  type("/new");
  fireEvent.click(saveBtn());
  expect(saves).toEqual(["/new"]);
  expect(saveBtn().disabled).toBe(true);
  fireEvent.submit(screen.getByLabelText("Folder"));
  expect(saves).toEqual(["/new"]);
});

test("Choose… of the saved folder does not save again", async () => {
  const restore = stubFetch(() => json({ path: "/old" }));
  const saves = mount("/old");
  fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
  await new Promise((r) => setTimeout(r, 50));
  expect(saves).toEqual([]);
  restore();
});

test("Choose… stays focusable while pending: aria-disabled, one request", async () => {
  const orig = globalThis.fetch;
  let n = 0;
  globalThis.fetch = mock(() => {
    n++;
    return new Promise<Response>(() => {});
  }) as never;
  mount();
  const btn = screen.getByRole("button", { name: "Choose…" });
  btn.focus();
  fireEvent.click(btn);
  await waitFor(() => expect(btn.getAttribute("aria-disabled")).toBe("true"));
  expect(btn.hasAttribute("disabled")).toBe(false);
  expect(document.activeElement).toBe(btn);
  fireEvent.click(btn);
  expect(n).toBe(1);
  globalThis.fetch = orig;
});
