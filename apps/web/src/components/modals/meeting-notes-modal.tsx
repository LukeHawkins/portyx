import { useQuery } from "@tanstack/react-query";
import { FormModal } from "@web/components/ui/form-modal";
import { fetchConfig } from "@web/lib/api";
import {
  DEFAULT_GATEWAY_URL,
  GATEWAY_MODELS,
  GATEWAY_TOKEN,
  type GatewayModel,
  streamChat,
} from "@web/lib/llm";
import { Check, Copy, Square } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";

/**
 * Meeting Notes modal: a one-shot transcript → tidy-notes tool, opened from a
 * utility shortcut in the shortcuts grid. Paste a (MacWhisper/WisprFlow)
 * transcript, hit "Get meeting notes", and the LLM gateway streams back
 * Summary / Discussion / Decisions / Action items, ready to paste into an email.
 *
 * Deliberately *not* a conversation: there is no history and the system prompt
 * below is hidden. All state is component-local, so closing the modal discards
 * everything — it's a fast capture tool, not a chat. Talks to the gateway
 * directly like the AI Assistant (ARCHITECTURE.md "Data Flow → AI").
 *
 * `streamFn` is injectable so tests can drive the UI without a real gateway.
 */
export function MeetingNotesModal({
  onClose,
  streamFn = streamChat,
}: {
  onClose: () => void;
  streamFn?: typeof streamChat;
}) {
  return (
    <FormModal title="Meeting Notes" onClose={onClose} maxWidth="max-w-2xl">
      <MeetingNotes streamFn={streamFn} />
    </FormModal>
  );
}

/** Hidden context handed to the model. Never shown in the UI. */
const MEETING_NOTES_PROMPT = `You are a meeting-notes assistant. You are given the raw transcript of a meeting. It is usually auto-generated, so it may contain transcription errors, filler words, false starts, and no speaker labels.

Turn it into clear, concise meeting notes that someone can scan in seconds and paste straight into an email.

Rules:
- Write in British English, plain and direct. No faff, no padding, no preamble, no sign-off.
- Be factual and grounded in the transcript. Never invent attendees, decisions, dates, or actions that are not supported by it.
- Use plain text only: no Markdown, no bold, no asterisks, and no em dashes (use a colon or a normal hyphen instead).
- Prefer short bullet points over prose. One idea per bullet. Keep it scannable.
- Omit any section that has no real content rather than padding it.

Output exactly these sections (skip any that are empty):

Summary
- One short line on the purpose and outcome of the meeting.

Discussion
- The key topics covered, as short bullets. Group related points; do not transcribe.

Decisions
- Each concrete decision that was agreed, one per bullet.

Action items
- Each follow-up, one per bullet, as "Owner: what they will do (due date if mentioned)". If the owner is unclear, use "Unassigned".

Output only the notes. No intro line such as "Here are your notes".`;

/** The tool itself, separated so the modal shell stays thin. */
function MeetingNotes({ streamFn }: { streamFn: typeof streamChat }) {
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const baseUrl = config.data?.settings.gateway.baseUrl || DEFAULT_GATEWAY_URL;

  const [transcript, setTranscript] = useState("");
  const [model, setModel] = useState<GatewayModel>("sonnet");
  const [notes, setNotes] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function generate(event: FormEvent) {
    event.preventDefault();
    const text = transcript.trim();
    if (!text || streaming) return;

    setNotes("");
    setError(null);
    setCopied(false);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await streamFn(
        {
          baseUrl,
          token: GATEWAY_TOKEN,
          model,
          messages: [
            { role: "system", content: MEETING_NOTES_PROMPT },
            { role: "user", content: text },
          ],
          signal: controller.signal,
        },
        (delta) => setNotes((prev) => prev + delta),
      );
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Gateway unavailable.");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setStreaming(false);
    }
  }

  function stop() {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  }

  async function copy() {
    try {
      await navigator.clipboard?.writeText(notes);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable (or denied) — nothing to do; the notes are still on screen.
    }
  }

  const waiting = streaming && notes === "";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <ModelSelect value={model} onChange={setModel} disabled={streaming} />
        <p className="text-[0.7rem] text-muted-foreground/60">Paste a transcript, get tidy notes</p>
      </div>

      <form onSubmit={generate} className="flex flex-col gap-3">
        <textarea
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          aria-label="Meeting transcript"
          placeholder="Paste your meeting transcript here…"
          rows={8}
          disabled={streaming}
          // biome-ignore lint/a11y/noAutofocus: modal textarea should be focused on open
          autoFocus
          className="w-full resize-y rounded-xl border border-border bg-foreground/[0.04] px-3.5 py-2.5 text-foreground text-sm leading-relaxed caret-accent transition-colors placeholder:text-muted-foreground focus-visible:border-accent/40 focus-visible:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60"
        />
        {streaming ? (
          <button
            type="button"
            onClick={stop}
            className="inline-flex items-center justify-center gap-2 self-end rounded-lg bg-foreground/10 px-4 py-2 font-medium text-foreground text-sm transition-colors hover:bg-foreground/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <Square className="size-3.5 fill-current" aria-hidden />
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={!transcript.trim()}
            className="self-end rounded-lg bg-accent px-4 py-2 font-medium text-accent-foreground text-sm transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40"
          >
            Get meeting notes
          </button>
        )}
      </form>

      {error && <p className="text-destructive text-xs">{error}</p>}

      {(notes || waiting) && (
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-foreground/[0.03] p-3.5">
          <div className="flex items-center justify-between">
            <span className="font-medium text-[0.62rem] text-muted-foreground uppercase tracking-[0.16em]">
              Notes
            </span>
            {notes && (
              <button
                type="button"
                onClick={copy}
                aria-label="Copy notes"
                className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-muted-foreground/70 text-xs transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                {copied ? (
                  <Check className="size-3.5" aria-hidden />
                ) : (
                  <Copy className="size-3.5" aria-hidden />
                )}
                {copied ? "Copied" : "Copy"}
              </button>
            )}
          </div>
          <div
            className="max-h-[48vh] overflow-y-auto whitespace-pre-wrap text-foreground/90 text-sm leading-relaxed"
            aria-live="polite"
          >
            {waiting ? <span className="text-muted-foreground/70">Generating…</span> : notes}
          </div>
        </div>
      )}
    </div>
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
