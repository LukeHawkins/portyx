import { useQuery } from "@tanstack/react-query";
import { FormModal } from "@web/components/ui/form-modal";
import { focusRing } from "@web/components/ui/settings-primitives";
import { fetchConfig } from "@web/lib/api";
import {
  type ChatMessage,
  DEFAULT_GATEWAY_URL,
  GATEWAY_MODELS,
  GATEWAY_TOKEN,
  type GatewayModel,
  streamChat,
} from "@web/lib/llm";
import { ArrowUp, Eraser, Square } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";

/**
 * AI Assistant modal: the streaming LLM chat UI, opened from a utility shortcut
 * in the shortcuts grid. Wraps the chat logic in a full-screen `FormModal`; the
 * tile previously in the dashboard centre column is gone — this is its replacement.
 *
 * `streamFn` is injectable so tests can drive the UI without a real gateway.
 */
export function AssistantModal({
  onClose,
  streamFn = streamChat,
}: {
  onClose: () => void;
  streamFn?: typeof streamChat;
}) {
  return (
    <FormModal title="AI Assistant" onClose={onClose} maxWidth="max-w-2xl">
      <AssistantChat streamFn={streamFn} />
    </FormModal>
  );
}

/** The chat UI itself, separated so the modal shell stays thin. */
function AssistantChat({ streamFn }: { streamFn: typeof streamChat }) {
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const baseUrl = config.data?.settings.gateway.baseUrl || DEFAULT_GATEWAY_URL;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [model, setModel] = useState<GatewayModel>("sonnet");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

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
      setMessages((prev) => dropTrailingEmptyAssistant(prev));
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Gateway unavailable.");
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
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <ModelSelect value={model} onChange={setModel} disabled={streaming} />
        {hasConversation && (
          <button
            type="button"
            onClick={clear}
            aria-label="Clear conversation"
            className={`grid size-7 place-items-center rounded-md text-muted-foreground/70 transition-colors hover:text-foreground ${focusRing}`}
          >
            <Eraser className="size-3.5" aria-hidden />
          </button>
        )}
      </div>

      {hasConversation && (
        <div
          ref={logRef}
          className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto pr-1 text-sm"
          aria-live="polite"
        >
          {messages.map((message, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: append-only transcript
            <Message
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
          data-autofocus
          className={`h-11 w-full rounded-xl border border-border bg-foreground/[0.04] pr-12 pl-3.5 text-foreground text-sm caret-accent transition-colors placeholder:text-muted-foreground focus-visible:border-accent/40 focus-visible:bg-foreground/[0.06] ${focusRing}`}
        />
        {/* One mounted button: keyboard focus stays on it when Send turns into Stop. */}
        <button
          // Always type="button": a type that flips on click would make the Stop click submit the form.
          type="button"
          onClick={(e) => (streaming ? stop() : e.currentTarget.form?.requestSubmit())}
          aria-disabled={!streaming && !input.trim()}
          aria-label={streaming ? "Stop" : "Send"}
          className={`-translate-y-1/2 absolute top-1/2 right-2 grid size-8 place-items-center rounded-lg transition-all aria-disabled:opacity-40 ${focusRing} ${
            streaming
              ? "bg-foreground/10 text-foreground hover:bg-foreground/15"
              : "bg-accent text-accent-foreground hover:brightness-110"
          }`}
        >
          {streaming ? (
            <Square className="size-3.5 fill-current" aria-hidden />
          ) : (
            <ArrowUp className="size-4" aria-hidden />
          )}
        </button>
      </form>
    </div>
  );
}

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
      onChange={(e) => !disabled && onChange(e.target.value as GatewayModel)}
      aria-disabled={disabled}
      aria-label="Model"
      className={`cursor-pointer rounded-md border border-border bg-foreground/[0.04] px-1.5 py-0.5 font-medium text-[0.62rem] text-muted-foreground uppercase tracking-[0.12em] transition-colors hover:text-foreground ${focusRing} aria-disabled:opacity-50`}
    >
      {GATEWAY_MODELS.map((m) => (
        <option key={m} value={m}>
          {m}
        </option>
      ))}
    </select>
  );
}

function appendDelta(messages: ChatMessage[], delta: string): ChatMessage[] {
  const last = messages[messages.length - 1];
  if (last?.role !== "assistant") return messages;
  return [...messages.slice(0, -1), { ...last, content: last.content + delta }];
}

function dropTrailingEmptyAssistant(messages: ChatMessage[]): ChatMessage[] {
  const last = messages[messages.length - 1];
  if (last?.role === "assistant" && last.content === "") return messages.slice(0, -1);
  return messages;
}
