import { afterEach, expect, mock, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantModal } from "@web/components/modals/assistant-modal";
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
      <AssistantModal onClose={() => {}} streamFn={streamFn} />
    </QueryClientProvider>,
  );
}

const noopStream: typeof streamChat = async () => {};

function ask(prompt: string) {
  fireEvent.change(screen.getByLabelText("Ask the assistant"), { target: { value: prompt } });
  fireEvent.click(screen.getByLabelText("Send"));
}

test("starts empty: no transcript, send disabled, model defaults to sonnet", () => {
  renderModal(noopStream);
  expect(screen.queryByLabelText("Clear conversation")).toBeNull();
  expect(screen.getByLabelText("Send").getAttribute("aria-disabled")).toBe("true");
  const select = screen.getByLabelText("Model") as HTMLSelectElement;
  expect(select.value).toBe("sonnet");
  expect(Array.from(select.options).map((o) => o.value)).toEqual(["sonnet", "opus", "haiku"]);
});

test("submitting a prompt renders the question and streams the reply", async () => {
  const streamFn: typeof streamChat = async (_req, onDelta) => {
    onDelta("Hello ");
    onDelta("world");
  };
  renderModal(streamFn);
  ask("hi there");

  expect(await screen.findByText("hi there")).toBeTruthy();
  expect(await screen.findByText("Hello world")).toBeTruthy();
});

test("drops the reply bubble when the stream completes with no content", async () => {
  const streamFn: typeof streamChat = async () => {};
  renderModal(streamFn);
  ask("say nothing");

  expect(await screen.findByText("say nothing")).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Thinking…")).toBeNull());
  expect(screen.getByLabelText("Clear conversation")).toBeTruthy();
});

test("shows a Thinking placeholder while the first token is pending", async () => {
  const streamFn: typeof streamChat = () => new Promise<void>(() => {});
  renderModal(streamFn);
  ask("slow one");

  expect(await screen.findByText("Thinking…")).toBeTruthy();
  expect(screen.getByLabelText("Stop")).toBeTruthy();
});

test("renders a quiet inline error and drops the empty reply when the gateway fails", async () => {
  const streamFn: typeof streamChat = async () => {
    throw new Error("Gateway error (500).");
  };
  renderModal(streamFn);
  ask("are you up?");

  expect(await screen.findByText("Gateway error (500).")).toBeTruthy();
  expect(screen.getByText("are you up?")).toBeTruthy();
  expect(screen.queryByText("Thinking…")).toBeNull();
});

test("clear resets the conversation", async () => {
  const streamFn: typeof streamChat = async (_req, onDelta) => onDelta("answer");
  renderModal(streamFn);
  ask("question");
  await screen.findByText("answer");

  fireEvent.click(screen.getByLabelText("Clear conversation"));
  await waitFor(() => {
    expect(screen.queryByText("question")).toBeNull();
    expect(screen.queryByText("answer")).toBeNull();
  });
});

test("Stop is a plain button and a Stop click does not submit the form again", async () => {
  const streamFn = mock<typeof streamChat>(() => new Promise<void>(() => {}));
  renderModal(streamFn);
  ask("first");
  const stop = await screen.findByLabelText("Stop");
  expect((stop as HTMLButtonElement).type).toBe("button");
  fireEvent.change(screen.getByLabelText("Ask the assistant"), {
    target: { value: "typed while streaming" },
  });
  fireEvent.click(stop);
  await waitFor(() => expect(screen.getByLabelText("Send")).toBeTruthy());
  expect((screen.getByLabelText("Send") as HTMLButtonElement).type).toBe("button");
  expect(streamFn).toHaveBeenCalledTimes(1);
});
