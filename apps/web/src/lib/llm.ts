/**
 * Minimal OpenAI-compatible client for the Phase 2 LLM gateway
 * (`claude-code-proxy`). Talks `POST /v1/chat/completions` with SSE streaming.
 * The daemon is deliberately *not* in this path — the SPA is a direct OpenAI
 * client (ARCHITECTURE.md "Data Flow"). Pure helpers (`buildChatRequest`,
 * `parseDataLines`, `chunkText`) are split out so request shaping and stream
 * parsing are unit-testable without a network.
 */

/** Per-request models the gateway maps (DEVOPS.md "LLM gateway"). */
export const GATEWAY_MODELS = ["sonnet", "opus", "haiku"] as const;
export type GatewayModel = (typeof GATEWAY_MODELS)[number];

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface ChatRequest {
  baseUrl: string;
  token: string;
  model: GatewayModel;
  messages: ChatMessage[];
  signal?: AbortSignal;
}

/** Gateway origin + token from the build-time env (Vite inlines `VITE_*`). */
export const GATEWAY_TOKEN = import.meta.env.VITE_GATEWAY_TOKEN ?? "";
export const DEFAULT_GATEWAY_URL = import.meta.env.VITE_GATEWAY_URL ?? "http://localhost:8787";

/** Shape the fetch call for a streaming completion (no I/O — testable). */
export function buildChatRequest({ baseUrl, token, model, messages, signal }: ChatRequest): {
  url: string;
  init: RequestInit;
} {
  return {
    url: `${baseUrl.replace(/\/+$/, "")}/v1/chat/completions`,
    init: {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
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

/** Best-effort human-readable message from a failed gateway response. */
async function gatewayErrorMessage(res: Response): Promise<string> {
  if (res.status === 401 || res.status === 403) return "Gateway rejected the token.";
  const detail = await res
    .text()
    .then((t) => t.trim())
    .catch(() => "");
  return detail ? `Gateway error (${res.status}): ${detail}` : `Gateway error (${res.status}).`;
}
