import { AI_PROXY_PREFIX } from "@shared";

/**
 * Minimal OpenAI-compatible client. Talks `POST ${AI_PROXY_PREFIX}/chat/completions`
 * (same origin) with SSE streaming. The daemon proxies the call to the gateway and
 * adds the token itself: the browser never holds it and sends no `Authorization`
 * header. Pure helpers (`buildChatRequest`,
 * `parseDataLines`, `chunkText`) are split out so request shaping and stream
 * parsing are unit-testable without a network.
 */

/** Shown when the daemon holds no token (503 `ai_unavailable`). */
export const AI_UNAVAILABLE_MESSAGE = "Connect an AI backend in Settings.";

/** Per-request models the gateway maps (DEVOPS.md "LLM gateway"). */
export const GATEWAY_MODELS = ["sonnet", "opus", "haiku"] as const;
export type GatewayModel = (typeof GATEWAY_MODELS)[number];

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface ChatRequest {
  model: GatewayModel;
  messages: ChatMessage[];
  signal?: AbortSignal;
}

/** Shape the fetch call for a streaming completion (no I/O — testable). */
export function buildChatRequest({ model, messages, signal }: ChatRequest): {
  url: string;
  init: RequestInit;
} {
  return {
    url: `${AI_PROXY_PREFIX}/chat/completions`,
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, messages, stream: true }),
      signal,
    },
  };
}

/**
 * Split an accumulated SSE buffer into the `data:` payloads it contains,
 * returning the trailing partial line to carry into the next read. SSE frames
 * arrive split arbitrarily across network chunks, so callers must buffer.
 */
export function parseDataLines(buffer: string): { payloads: string[]; rest: string } {
  const lines = buffer.split("\n");
  // The last element is a (possibly empty / partial) line — keep it buffered.
  const rest = lines.pop() ?? "";
  const payloads: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("data:")) payloads.push(trimmed.slice("data:".length).trim());
  }
  return { payloads, rest };
}

/** Pull the text delta out of one OpenAI stream payload (`""` if none/unparseable). */
export function chunkText(payload: string): string {
  if (!payload || payload === "[DONE]") return "";
  try {
    const json = JSON.parse(payload) as {
      choices?: Array<{ delta?: { content?: string } }>;
    };
    return json.choices?.[0]?.delta?.content ?? "";
  } catch {
    // A malformed frame shouldn't abort the whole stream — skip it.
    return "";
  }
}

/** Yield successive text deltas from an OpenAI SSE byte stream until `[DONE]`. */
export async function* streamDeltas(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { payloads, rest } = parseDataLines(buffer);
      buffer = rest;
      for (const payload of payloads) {
        if (payload === "[DONE]") return;
        const text = chunkText(payload);
        if (text) yield text;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Stream a chat completion, invoking `onDelta` with each text fragment as it
 * arrives. Throws a readable Error on a non-OK response or missing body so the
 * caller can render a graceful gateway-down state.
 */
export async function streamChat(req: ChatRequest, onDelta: (text: string) => void): Promise<void> {
  const { url, init } = buildChatRequest(req);
  const res = await fetch(url, init);
  if (!res.ok || !res.body) {
    throw new Error(await gatewayErrorMessage(res));
  }
  for await (const delta of streamDeltas(res.body)) onDelta(delta);
}

/** Best-effort human-readable message from a failed proxy response. */
async function gatewayErrorMessage(res: Response): Promise<string> {
  const raw = await res
    .text()
    .then((t) => t.trim())
    .catch(() => "");
  let code = "";
  try {
    code = (JSON.parse(raw) as { code?: string }).code ?? "";
  } catch {
    // Not JSON: fall through to the generic message.
  }
  if (res.status === 503 && code === "ai_unavailable") return AI_UNAVAILABLE_MESSAGE;
  if (res.status === 401 || res.status === 403) return "The AI backend rejected the token.";
  if (res.status === 502 || code === "ai_upstream") {
    return "The AI backend could not be reached. Check the base URL in Settings.";
  }
  return raw ? `Gateway error (${res.status}): ${raw}` : `Gateway error (${res.status}).`;
}
