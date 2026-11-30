import type { PortyxConfig } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { focusRing } from "@web/components/ui/settings-primitives";
import { fetchConfig, fetchUpdate, patchConfig } from "@web/lib/api";
import { Check, Copy, ExternalLink, X } from "lucide-react";
import { useRef, useState } from "react";

/** The command the notice offers. The user runs it in Terminal: portyx never installs by itself. */
export const UPDATE_COMMAND = "portyx update";

/**
 * A small corner notice when the daily check found a newer release. It only informs: it shows the
 * command to copy and a link to the release page. Closing saves `dismissedUpdate`, so the notice
 * stays away until a newer version. It waits for the config, and never shows over the welcome card.
 * The update state is fetched once on load: the page does not poll.
 */
export function UpdateNotice() {
  const queryClient = useQueryClient();
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const update = useQuery({
    queryKey: ["update"],
    queryFn: fetchUpdate,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  const dismiss = useMutation({
    mutationFn: (version: string) => patchConfig({ dismissedUpdate: version }),
    onSuccess: (newConfig) => queryClient.setQueryData<PortyxConfig>(["config"], newConfig),
  });
  const [copied, setCopied] = useState(false);
  const commandRef = useRef<HTMLElement>(null);

  const settings = config.data?.settings;
  const state = update.data;
  if (!settings || !state?.available || !state.latest) return null;
  if (settings.updateCheck === false) return null;
  if (settings.onboarded === false) return null;
  if (settings.dismissedUpdate === state.latest) return null;
  const latest = state.latest;

  async function copy() {
    try {
      await navigator.clipboard.writeText(UPDATE_COMMAND);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard access: select the text so the user can copy it by hand.
      const node = commandRef.current;
      const selection = window.getSelection();
      if (node && selection) {
        const range = document.createRange();
        range.selectNodeContents(node);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
  }

  return (
    <div
      role="status"
      data-testid="update-notice"
      className="update-notice glass fixed right-4 bottom-4 z-20 flex max-w-xs flex-col gap-2 rounded-2xl p-4 pr-10"
    >
      <button
        type="button"
        aria-label="Dismiss update notice"
        onClick={() => dismiss.mutate(latest)}
        className={`absolute top-3 right-3 grid size-6 place-items-center rounded text-muted-foreground transition-colors hover:text-foreground ${focusRing}`}
      >
        <X className="size-3.5" aria-hidden />
      </button>
      <p className="font-medium text-foreground text-sm">portyx {latest} is out.</p>
      <p className="flex items-center gap-1.5 text-muted-foreground text-sm">
        <span>Run</span>
        <code
          ref={commandRef}
          className="rounded bg-foreground/[0.08] px-1.5 py-0.5 text-foreground text-xs"
        >
          {UPDATE_COMMAND}
        </code>
        <span>in Terminal.</span>
        <button
          type="button"
          aria-label={copied ? "Copied" : "Copy update command"}
          onClick={() => void copy()}
          className={`grid size-6 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:text-foreground ${focusRing}`}
        >
          {copied ? (
            <Check className="size-3.5" aria-hidden />
          ) : (
            <Copy className="size-3.5" aria-hidden />
          )}
        </button>
      </p>
      {state.url && (
        <a
          href={state.url}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex w-fit items-center gap-1 rounded text-foreground/80 text-sm underline-offset-2 hover:text-foreground hover:underline ${focusRing}`}
        >
          What's new
          <ExternalLink className="size-3" aria-hidden />
        </a>
      )}
    </div>
  );
}
