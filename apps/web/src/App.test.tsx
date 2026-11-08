import { afterEach, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { OPEN_SETTINGS_EVENT } from "@web/components/tiles/weather-tile";
import { App, currentModals, ModalBoundary, rebuildLazy } from "./App";

afterEach(cleanup);

test("renders the bento dashboard shell with its tile sections", () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  );

  // The shell (and every tile) is always in the DOM — the entrance only toggles
  // opacity/animation via `.tile-reveal`, so the labels are present immediately.
  expect(screen.getByText("Localhost")).toBeTruthy();
  expect(screen.getByText("Now Playing")).toBeTruthy();
  expect(screen.getByText("Shortcuts")).toBeTruthy();
});

function Boom(): never {
  throw new Error("chunk failed");
}

test("ModalBoundary contains a failing child: calls onFail once, shows nothing, keeps siblings", () => {
  const onFail = mock(() => {});
  const spy = mock(() => {});
  const realError = console.error;
  console.error = spy;
  try {
    render(
      <>
        <p>dashboard</p>
        <ModalBoundary resetKey="a" onFail={onFail}>
          <Boom />
        </ModalBoundary>
      </>,
    );
  } finally {
    console.error = realError;
  }
  expect(onFail).toHaveBeenCalledTimes(1);
  expect(screen.getByText("dashboard")).toBeTruthy();
});

test("ModalBoundary shows its children again when resetKey changes", () => {
  const realError = console.error;
  console.error = () => {};
  const tree = (key: string, bad: boolean) => (
    <ModalBoundary resetKey={key} onFail={() => {}}>
      {bad ? <Boom /> : <p>dialog</p>}
    </ModalBoundary>
  );
  try {
    const { rerender } = render(tree("a", true));
    expect(screen.queryByText("dialog")).toBeNull();
    rerender(tree("b", false));
    expect(screen.getByText("dialog")).toBeTruthy();
  } finally {
    console.error = realError;
  }
});

test("rebuildLazy swaps in fresh lazy components, so a cached rejection is not replayed", () => {
  const before = currentModals();
  rebuildLazy();
  const after = currentModals();
  expect(after.Settings).not.toBe(before.Settings);
  expect(after.Assistant).not.toBe(before.Assistant);
  expect(after.MeetingNotes).not.toBe(before.MeetingNotes);
});

test("the weather tile's open-settings event opens the Settings dialog", async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  );
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT));
  expect(await screen.findByRole("dialog", { name: "Settings", hidden: true })).toBeTruthy();
});

test("the open-settings event can name the Widgets section and Settings scrolls to it", async () => {
  const scrolled: string[] = [];
  const proto = Element.prototype as unknown as { scrollIntoView?: () => void };
  const prev = proto.scrollIntoView;
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value(this: Element) {
      scrolled.push(this.id);
    },
  });
  try {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    );
    window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { section: "widgets" } }));
    await screen.findByRole("dialog", { name: "Settings", hidden: true });
    await waitFor(() => expect(scrolled).toEqual(["settings-widgets"]));
  } finally {
    if (prev) proto.scrollIntoView = prev;
    else delete proto.scrollIntoView;
  }
});
