import { afterEach, expect, test } from "bun:test";
import type { PortyxConfig } from "@shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AssistantTile } from "@web/components/tiles/assistant-tile";
import type { streamChat } from "@web/lib/llm";

// RTL's auto-cleanup doesn't fire under bun:test (see services-tile.test.tsx).
afterEach(cleanup);

const config: PortyxConfig = {
  services: [],
  shortcuts: [],
  settings: {
    theme: "dark",
    wallpaper: null,
    location: { lat: 0, lon: 0, label: "X" },
    intervals: { services: 5000, nowPlaying: 2000, weather: 900000 },
    gateway: { baseUrl: "http://localhost:8787" },
  },
};

function renderTile(streamFn: typeof streamChat) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  queryClient.setQueryData<PortyxConfig>(["config"], config);
  render(
    <QueryClientProvider client={queryClient}>
      <AssistantTile streamFn={streamFn} />
    </QueryClientProvider>,
  );
}

const noopStream: typeof streamChat = async () => {};

function ask(prompt: string) {
  fireEvent.change(screen.getByLabelText("Ask the assistant"), { target: { value: prompt } });
  fireEvent.click(screen.getByLabelText("Send"));
}

test("starts empty: no transcript, send disabled, model defaults to sonnet", () => {
  renderTile(noopStream);
  expect(screen.queryByLabelText("Clear conversation")).toBeNull();
  expect((screen.getByLabelText("Send") as HTMLButtonElement).disabled).toBe(true);
  const select = screen.getByLabelText("Model") as HTMLSelectElement;
  expect(select.value).toBe("sonnet");
  expect(Array.from(select.options).map((o) => o.value)).toEqual(["sonnet", "opus", "haiku"]);
});

test("submitting a prompt renders the question and streams the reply", async () => {
  const streamFn: typeof streamChat = async (_req, onDelta) => {
    onDelta("Hello ");
    onDelta("world");
  };
  renderTile(streamFn);
  ask("hi there");

  expect(await screen.findByText("hi there")).toBeTruthy();
  expect(await screen.findByText("Hello world")).toBeTruthy();
});

test("drops the reply bubble when the stream completes with no content", async () => {
  // Resolves without ever calling onDelta (empty completion).
  const streamFn: typeof streamChat = async () => {};
  renderTile(streamFn);
  ask("say nothing");

  expect(await screen.findByText("say nothing")).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Thinking…")).toBeNull());
  // Only the question remains — no blank assistant turn.
  expect(screen.getByLabelText("Clear conversation")).toBeTruthy();
});

test("shows a Thinking placeholder while the first token is pending", async () => {
  // A stream that never resolves keeps the tile in the streaming state.
  const streamFn: typeof streamChat = () => new Promise<void>(() => {});
  renderTile(streamFn);
  ask("slow one");

  expect(await screen.findByText("Thinking…")).toBeTruthy();
  // The send button has flipped to a stop control.
  expect(screen.getByLabelText("Stop")).toBeTruthy();
});

test("renders a quiet inline error and drops the empty reply when the gateway fails", async () => {
  const streamFn: typeof streamChat = async () => {
    throw new Error("Gateway error (500).");
  };
  renderTile(streamFn);
  ask("are you up?");

  expect(await screen.findByText("Gateway error (500).")).toBeTruthy();
  // The question stays; no empty assistant turn lingers behind it.
  expect(screen.getByText("are you up?")).toBeTruthy();
  expect(screen.queryByText("Thinking…")).toBeNull();
});

test("clear resets the conversation", async () => {
  const streamFn: typeof streamChat = async (_req, onDelta) => onDelta("answer");
  renderTile(streamFn);
  ask("question");
  await screen.findByText("answer");

  fireEvent.click(screen.getByLabelText("Clear conversation"));
  await waitFor(() => {
    expect(screen.queryByText("question")).toBeNull();
    expect(screen.queryByText("answer")).toBeNull();
  });
});
