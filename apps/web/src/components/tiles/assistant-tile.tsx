import { useQuery } from "@tanstack/react-query";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { fetchConfig } from "@web/lib/api";
import {
  type ChatMessage,
  DEFAULT_GATEWAY_URL,
  GATEWAY_MODELS,
  GATEWAY_TOKEN,
  type GatewayModel,
  streamChat,
} from "@web/lib/llm";
import { ArrowUp, Eraser, Sparkles, Square } from "lucide-react";
import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from "react";

/**
 * The Assistant tile (centre column, below the clock): an ask-bar wired to the
 * Phase 2 LLM gateway. Type a prompt → the reply streams in token-by-token over
 * SSE (`lib/llm.ts`); a model selector picks opus/sonnet/haiku. The gateway is a
 * direct OpenAI client call — the daemon is not in this path (ARCHITECTURE.md).
 * The base URL comes from the live config (settings.gateway.baseUrl); the bearer
 * token is the build-time `VITE_GATEWAY_TOKEN`. A failed request renders a quiet
 * inline error rather than throwing (graceful gateway-down state).
 *
 * `streamFn` is injectable so tests can drive the UI without a real gateway.
 */
export function AssistantTile({
  style,
  streamFn = streamChat,
}: {
  style?: CSSProperties;
  streamFn?: typeof streamChat;
}) {
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const baseUrl = config.data?.settings.gateway.baseUrl || DEFAULT_GATEWAY_URL;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [model, setModel] = useState<GatewayModel>("sonnet");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  // Abort any in-flight stream when the tile unmounts.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Keep the transcript pinned to the latest content as it streams in.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on every message mutation
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const prompt = input.trim();
    if (!prompt || streaming) return;

    const history: ChatMessage[] = [...messages, { role: "user", content: prompt }];
    // Seed an empty assistant turn that deltas accumulate into.
    setMessages([...history, { role: "assistant", content: "" }]);
    setInput("");
    setError(null);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamFn(
        { baseUrl, token: GATEWAY_TOKEN, model, messages: history, signal: controller.signal },
        (delta) => setMessages((prev) => appendDelta(prev, delta)),
      );
      // A completion that streamed nothing shouldn't leave a blank reply bubble.
      setMessages((prev) => dropTrailingEmptyAssistant(prev));
    } catch (err) {
      if (controller.signal.aborted) return; // stopped or unmounted — not an error
      setError(err instanceof Error ? err.message : "Gateway unavailable.");
      // Drop the empty assistant turn so the failed exchange doesn't linger.
      setMessages((prev) => dropTrailingEmptyAssistant(prev));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setStreaming(false);
    }
  }

  function stop() {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
    setMessages((prev) => dropTrailingEmptyAssistant(prev));
  }

  function clear() {
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setError(null);
    setStreaming(false);
  }

  const hasConversation = messages.length > 0;

  return (
    <GlassCard className="flex flex-col gap-3 p-5" style={style}>
      <TileHeader
        label="Assistant"
        icon={<Sparkles className="size-3.5" />}
        trailing={
          <div className="flex items-center gap-2">
            {hasConversation && (
              <button
                type="button"
                onClick={clear}
                aria-label="Clear conversation"
                className="grid size-5 place-items-center rounded text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <Eraser className="size-3.5" aria-hidden />
              </button>
            )}
            <ModelSelect value={model} onChange={setModel} disabled={streaming} />
          </div>
        }
      />

      {hasConversation && (
        <div
          ref={logRef}
          className="flex max-h-44 flex-col gap-3 overflow-y-auto pr-1 text-sm"
          aria-live="polite"
        >
          {messages.map((message, i) => (
            <Message
              // Index key is fine: messages are only appended/cleared, never reordered.
              // biome-ignore lint/suspicious/noArrayIndexKey: append-only transcript
              key={i}
              message={message}
              thinking={streaming && i === messages.length - 1 && message.content === ""}
            />
          ))}
        </div>
      )}

      {error && <p className="text-destructive text-xs">{error}</p>}

      <form onSubmit={submit} className="relative">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-label="Ask the assistant"
          placeholder="Ask anything…"
          autoComplete="off"
          className="h-11 w-full rounded-xl border border-border bg-foreground/[0.04] pr-12 pl-3.5 text-foreground text-sm caret-accent transition-colors placeholder:text-muted-foreground focus-visible:border-accent/40 focus-visible:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        />
        {streaming ? (
          <button
            type="button"
            onClick={stop}
            aria-label="Stop"
            className="-translate-y-1/2 absolute top-1/2 right-2 grid size-8 place-items-center rounded-lg bg-foreground/10 text-foreground transition-colors hover:bg-foreground/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <Square className="size-3.5 fill-current" aria-hidden />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send"
            className="-translate-y-1/2 absolute top-1/2 right-2 grid size-8 place-items-center rounded-lg bg-accent text-accent-foreground transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
          >
            <ArrowUp className="size-4" aria-hidden />
          </button>
        )}
      </form>
    </GlassCard>
  );
}

/** A single transcript turn: user prompt (accent chip) or assistant reply (plain). */
function Message({ message, thinking }: { message: ChatMessage; thinking: boolean }) {
  if (message.role === "user") {
    return (
      <p className="self-end max-w-[85%] whitespace-pre-wrap rounded-xl rounded-br-sm bg-accent/15 px-3 py-1.5 text-foreground">
        {message.content}
      </p>
    );
  }
  return (
    <p className="max-w-[92%] whitespace-pre-wrap text-foreground/90 leading-relaxed">
      {thinking ? <span className="text-muted-foreground/70">Thinking…</span> : message.content}
    </p>
  );
}

/** Compact model picker (opus/sonnet/haiku) styled like the tile chrome. */
function ModelSelect({
  value,
  onChange,
  disabled,
}: {
  value: GatewayModel;
  onChange: (model: GatewayModel) => void;
  disabled: boolean;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as GatewayModel)}
      disabled={disabled}
      aria-label="Model"
      className="cursor-pointer rounded-md border border-border bg-foreground/[0.04] px-1.5 py-0.5 font-medium text-[0.62rem] text-muted-foreground uppercase tracking-[0.12em] transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50"
    >
      {GATEWAY_MODELS.map((m) => (
        <option key={m} value={m}>
          {m}
        </option>
      ))}
    </select>
  );
}

/** Append a streamed delta to the trailing assistant turn. */
function appendDelta(messages: ChatMessage[], delta: string): ChatMessage[] {
  const last = messages[messages.length - 1];
  if (last?.role !== "assistant") return messages;
  return [...messages.slice(0, -1), { ...last, content: last.content + delta }];
}

/** Remove a trailing assistant turn that never received content (failed/stopped). */
function dropTrailingEmptyAssistant(messages: ChatMessage[]): ChatMessage[] {
  const last = messages[messages.length - 1];
  if (last?.role === "assistant" && last.content === "") return messages.slice(0, -1);
  return messages;
}
