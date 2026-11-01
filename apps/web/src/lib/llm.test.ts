import { afterEach, expect, mock, test } from "bun:test";
import {
  buildChatRequest,
  chunkText,
  parseDataLines,
  streamChat,
  streamDeltas,
} from "@web/lib/llm";

// --- buildChatRequest (request shaping) -----------------------------------

test("buildChatRequest targets the same-origin proxy with no Authorization header", () => {
  const { url, init } = buildChatRequest({
    model: "opus",
    messages: [{ role: "user", content: "hi" }],
  });

  expect(url).toBe("/api/ai/v1/chat/completions");
  expect(init.method).toBe("POST");
  const headers = init.headers as Record<string, string>;
  expect(Object.keys(headers).map((k) => k.toLowerCase())).not.toContain("authorization");
  expect(headers["content-type"]).toBe("application/json");

  const body = JSON.parse(init.body as string);
  expect(body).toEqual({
    model: "opus",
    messages: [{ role: "user", content: "hi" }],
    stream: true,
  });
});

test("buildChatRequest forwards the abort signal", () => {
  const controller = new AbortController();
  const { init } = buildChatRequest({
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
  await streamChat({ model: "sonnet", messages: [] }, (d) => out.push(d));
  expect(out.join("")).toBe("one two");
});

test("streamChat throws a token-specific message on 401", async () => {
  globalThis.fetch = mock(
    async () => new Response("unauthorized", { status: 401 }),
  ) as unknown as typeof fetch;
  await expect(streamChat({ model: "sonnet", messages: [] }, () => {})).rejects.toThrow(
    "The AI backend rejected the token.",
  );
});

test("streamChat sends no Authorization header to the proxy URL", async () => {
  const fetchMock = mock(
    async (_url: string, _init?: RequestInit) =>
      new Response(streamOf(["data: [DONE]\n\n"]), { status: 200 }),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await streamChat({ model: "sonnet", messages: [] }, () => {});
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("/api/ai/v1/chat/completions");
  const names = Object.keys(init.headers as Record<string, string>).map((k) => k.toLowerCase());
  expect(names).not.toContain("authorization");
});

test("streamChat maps 503 ai_unavailable to the Connect message", async () => {
  globalThis.fetch = mock(
    async () =>
      new Response(JSON.stringify({ error: "No AI token", code: "ai_unavailable" }), {
        status: 503,
      }),
  ) as unknown as typeof fetch;
  await expect(streamChat({ model: "sonnet", messages: [] }, () => {})).rejects.toThrow(
    "Connect an AI backend in Settings.",
  );
});

test("streamChat maps 502 ai_upstream to a backend-unreachable message", async () => {
  globalThis.fetch = mock(
    async () =>
      new Response(JSON.stringify({ error: "down", code: "ai_upstream" }), { status: 502 }),
  ) as unknown as typeof fetch;
  await expect(streamChat({ model: "sonnet", messages: [] }, () => {})).rejects.toThrow(
    /could not be reached/,
  );
});

test("streamChat throws a status-bearing message on a generic failure", async () => {
  globalThis.fetch = mock(
    async () => new Response("boom", { status: 500 }),
  ) as unknown as typeof fetch;
  await expect(streamChat({ model: "sonnet", messages: [] }, () => {})).rejects.toThrow(/500/);
});
