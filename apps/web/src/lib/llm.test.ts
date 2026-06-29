import { afterEach, expect, mock, test } from "bun:test";
import {
  buildChatRequest,
  chunkText,
  parseDataLines,
  streamChat,
  streamDeltas,
} from "@web/lib/llm";

// --- buildChatRequest (request shaping) -----------------------------------

test("buildChatRequest targets /v1/chat/completions with bearer auth and a streaming body", () => {
  const { url, init } = buildChatRequest({
    baseUrl: "http://localhost:8787",
    token: "secret",
    model: "opus",
    messages: [{ role: "user", content: "hi" }],
  });

  expect(url).toBe("http://localhost:8787/v1/chat/completions");
  expect(init.method).toBe("POST");
  const headers = init.headers as Record<string, string>;
  expect(headers.authorization).toBe("Bearer secret");
  expect(headers["content-type"]).toBe("application/json");

  const body = JSON.parse(init.body as string);
  expect(body).toEqual({
    model: "opus",
    messages: [{ role: "user", content: "hi" }],
    stream: true,
  });
});

test("buildChatRequest trims trailing slashes off the base URL", () => {
  const { url } = buildChatRequest({
    baseUrl: "https://gw.example.com///",
    token: "t",
    model: "sonnet",
    messages: [],
  });
  expect(url).toBe("https://gw.example.com/v1/chat/completions");
});

test("buildChatRequest forwards the abort signal", () => {
  const controller = new AbortController();
  const { init } = buildChatRequest({
    baseUrl: "http://localhost:8787",
    token: "t",
    model: "haiku",
    messages: [],
    signal: controller.signal,
  });
  expect(init.signal).toBe(controller.signal);
});

// --- parseDataLines / chunkText (stream parsing) --------------------------

test("parseDataLines extracts data payloads and buffers the trailing partial line", () => {
  const { payloads, rest } = parseDataLines('data: {"a":1}\ndata: {"b":2}\ndata: {"c"');
  expect(payloads).toEqual(['{"a":1}', '{"b":2}']);
  expect(rest).toBe('data: {"c"'); // incomplete frame held back for the next read
});

test("parseDataLines ignores non-data lines (comments, blanks)", () => {
  const { payloads } = parseDataLines(': keep-alive\n\ndata: {"x":1}\n');
  expect(payloads).toEqual(['{"x":1}']);
});

test("chunkText pulls the delta content from an OpenAI chunk", () => {
  const payload = JSON.stringify({ choices: [{ delta: { content: "Hello" } }] });
  expect(chunkText(payload)).toBe("Hello");
});

test("chunkText returns empty string for [DONE], empty, role-only, and malformed frames", () => {
  expect(chunkText("[DONE]")).toBe("");
  expect(chunkText("")).toBe("");
  expect(chunkText(JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }))).toBe("");
  expect(chunkText("{not json")).toBe("");
});

// --- streamDeltas (end-to-end SSE parsing) --------------------------------

/** A ReadableStream that emits each given string as a separate UTF-8 chunk. */
function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<string[]> {
  const out: string[] = [];
  for await (const delta of streamDeltas(stream)) out.push(delta);
  return out;
}

test("streamDeltas yields each content delta in order until [DONE]", async () => {
  const frame = (c: string) =>
    `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`;
  const deltas = await collect(streamOf([frame("Hel"), frame("lo"), "data: [DONE]\n\n"]));
  expect(deltas).toEqual(["Hel", "lo"]);
});

test("streamDeltas reassembles frames split across chunk boundaries", async () => {
  const full = `data: ${JSON.stringify({ choices: [{ delta: { content: "split" } }] })}\n\n`;
  const mid = Math.floor(full.length / 2);
  const deltas = await collect(streamOf([full.slice(0, mid), full.slice(mid), "data: [DONE]\n\n"]));
  expect(deltas).toEqual(["split"]);
});

test("streamDeltas stops at [DONE] and ignores any trailing frames", async () => {
  const frame = (c: string) =>
    `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`;
  const deltas = await collect(streamOf([frame("a"), "data: [DONE]\n\n", frame("late")]));
  expect(deltas).toEqual(["a"]);
});

// --- streamChat (error / empty states) ------------------------------------

const origFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = origFetch;
});

test("streamChat invokes onDelta for each fragment of a successful stream", async () => {
  const frame = (c: string) =>
    `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`;
  globalThis.fetch = mock(
    async () =>
      new Response(streamOf([frame("one "), frame("two"), "data: [DONE]\n\n"]), { status: 200 }),
  ) as unknown as typeof fetch;

  const out: string[] = [];
  await streamChat(
    { baseUrl: "http://localhost:8787", token: "t", model: "sonnet", messages: [] },
    (d) => out.push(d),
  );
  expect(out.join("")).toBe("one two");
});

test("streamChat throws a token-specific message on 401", async () => {
  globalThis.fetch = mock(
    async () => new Response("unauthorized", { status: 401 }),
  ) as unknown as typeof fetch;
  await expect(
    streamChat({ baseUrl: "http://x", token: "bad", model: "sonnet", messages: [] }, () => {}),
  ).rejects.toThrow("Gateway rejected the token.");
});

test("streamChat throws a status-bearing message on a generic failure", async () => {
  globalThis.fetch = mock(
    async () => new Response("boom", { status: 500 }),
  ) as unknown as typeof fetch;
  await expect(
    streamChat({ baseUrl: "http://x", token: "t", model: "sonnet", messages: [] }, () => {}),
  ).rejects.toThrow(/500/);
});
