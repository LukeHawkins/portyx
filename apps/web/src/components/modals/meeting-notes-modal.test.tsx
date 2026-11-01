import { afterEach, expect, mock, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MeetingNotesModal } from "@web/components/modals/meeting-notes-modal";
import type { streamChat } from "@web/lib/llm";

afterEach(cleanup);

const config: PortyxConfig = {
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
    location: { lat: 0, lon: 0, label: "X" },
    intervals: { services: 5000, nowPlaying: 2000, weather: 900000 },
    gateway: { baseUrl: "http://localhost:8787" },
    overlayOpacity: 1,
    searchHistory: true,
    tabPriority: ["search", "quick-launch", "shortcuts"],
  },
};

function renderModal(streamFn: typeof streamChat) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<PortyxConfig>(["config"], config);
  render(
    <QueryClientProvider client={queryClient}>
      <MeetingNotesModal onClose={() => {}} streamFn={streamFn} />
    </QueryClientProvider>,
  );
}

const noopStream: typeof streamChat = async () => {};

function paste(text: string) {
  fireEvent.change(screen.getByLabelText("Meeting transcript"), { target: { value: text } });
}

test("starts empty: no notes, submit disabled, model defaults to sonnet", () => {
  renderModal(noopStream);
  const submit = screen.getByText("Get meeting notes") as HTMLButtonElement;
  expect(submit.getAttribute("aria-disabled")).toBe("true");
  expect(screen.queryByLabelText("Copy notes")).toBeNull();
  const select = screen.getByLabelText("Model") as HTMLSelectElement;
  expect(select.value).toBe("sonnet");
  expect(Array.from(select.options).map((o) => o.value)).toEqual(["sonnet", "opus", "haiku"]);
});

test("sends transcript as a user message under the hidden system prompt", async () => {
  let captured: { role: string; content: string }[] = [];
  const streamFn: typeof streamChat = async (req, onDelta) => {
    captured = req.messages;
    onDelta("Summary\n- Quick sync.");
  };
  renderModal(streamFn);
  paste("we agreed to ship friday");
  fireEvent.click(screen.getByText("Get meeting notes"));

  expect(await screen.findByText(/Quick sync/)).toBeTruthy();
  expect(captured[0]?.role).toBe("system");
  expect(captured[0]?.content).toContain("meeting-notes assistant");
  expect(captured[1]).toEqual({ role: "user", content: "we agreed to ship friday" });
  // Output panel offers a copy affordance once notes exist.
  expect(screen.getByLabelText("Copy notes")).toBeTruthy();
});

test("shows a Generating placeholder and a Stop button while the first token is pending", async () => {
  const streamFn: typeof streamChat = () => new Promise<void>(() => {});
  renderModal(streamFn);
  paste("long transcript");
  fireEvent.click(screen.getByText("Get meeting notes"));

  expect(await screen.findByText("Generating…")).toBeTruthy();
  expect(screen.getByText("Stop")).toBeTruthy();
});

test("renders a quiet inline error when the gateway fails", async () => {
  const streamFn: typeof streamChat = async () => {
    throw new Error("Gateway error (500).");
  };
  renderModal(streamFn);
  paste("did it work?");
  fireEvent.click(screen.getByText("Get meeting notes"));

  expect(await screen.findByText("Gateway error (500).")).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Generating…")).toBeNull());
});

test("Stop is a plain button and a Stop click does not restart the stream", async () => {
  const streamFn = mock<typeof streamChat>(() => new Promise<void>(() => {}));
  renderModal(streamFn);
  paste("some transcript");
  fireEvent.click(screen.getByText("Get meeting notes"));
  const stop = await screen.findByText("Stop");
  const button = stop.closest("button") as HTMLButtonElement;
  expect(button.type).toBe("button");
  fireEvent.click(button);
  const idle = (await screen.findByText("Get meeting notes")) as HTMLButtonElement;
  expect(idle.type).toBe("button");
  expect(streamFn).toHaveBeenCalledTimes(1);
});
