import type { PortyxConfig, RestoreResponse } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { focusRing } from "@web/components/ui/settings-primitives";
import { fetchBackupStatus, ImportError, restoreConfig } from "@web/lib/api";
import { useState } from "react";

/** Holds the backup file whose offer the user dismissed, so new tabs stay quiet. */
export const RESTORE_DISMISSED_KEY = "portyx.restoreDismissed";

function readDismissed(): string | null {
  try {
    return localStorage.getItem(RESTORE_DISMISSED_KEY);
  } catch {
    return null;
  }
}

/** Cache key for the notes to show after a restore (set by `useRestoreBackup`). */
const RESTORE_NOTES_KEY = ["restore-notes"];

/**
 * What a restore cannot bring back, as plain sentences. The daemon sends the
 * `ai_token_not_restored` note when the AI token was left out. An image background with no
 * folder needs the folder picked again.
 */
export function restoreNotes(config: RestoreResponse): string[] {
  const notes: string[] = [];
  if (config.restoreNotes?.includes("ai_token_not_restored")) {
    notes.push("Reconnect your AI backend in Settings: tokens are never stored in backups");
  }
  if (config.restoreNotes?.includes("gateway_not_restored")) {
    notes.push(
      "Set your AI gateway again in Settings: a backup restores only a gateway on this Mac",
    );
  }
  const settings = config.settings;
  if (settings?.background?.mode === "image" && !settings.wallpapersDir) {
    notes.push("Pick your image folder again in Settings > Background");
  }
  return notes;
}

/** Restore one backup file. Shared by this notice and the first-run welcome card. */
export function useRestoreBackup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: string) => restoreConfig(file),
    onSuccess: (response) => {
      const { restoreNotes: _notes, ...config } = response;
      queryClient.setQueryData<string[]>(RESTORE_NOTES_KEY, restoreNotes(response));
      queryClient.setQueryData<PortyxConfig>(["config"], config);
      for (const key of ["shortcuts", "services", "backup-status"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

/**
 * First-run offer: when the daemon finds a fresh config and a valid backup, ask once
 * whether to restore it. Dismiss is remembered in `localStorage` for that backup file.
 */
export function RestoreNotice() {
  const [dismissedFile, setDismissedFile] = useState<string | null>(readDismissed);
  const status = useQuery({ queryKey: ["backup-status"], queryFn: fetchBackupStatus });

  const restore = useRestoreBackup();
  const notes = useQuery<string[]>({
    queryKey: RESTORE_NOTES_KEY,
    queryFn: () => [],
    enabled: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const [notesClosed, setNotesClosed] = useState(false);

  if (notes.data?.length && !notesClosed) {
    return (
      <div
        role="status"
        className="glass fixed right-4 bottom-4 z-20 flex max-w-sm flex-col gap-3 rounded-2xl p-4"
      >
        <p className="text-foreground text-sm">Your backup is restored.</p>
        {notes.data.map((n) => (
          <p key={n} className="text-muted-foreground text-sm">
            {n}
          </p>
        ))}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setNotesClosed(true)}
            className={`rounded-lg border border-border bg-foreground/[0.04] px-3 py-1.5 text-foreground text-sm transition-colors hover:bg-foreground/[0.08] ${focusRing}`}
          >
            OK
          </button>
        </div>
      </div>
    );
  }

  const offer = status.data?.restore;
  if (!offer || dismissedFile === offer.file) return null;

  const detail = restore.isError
    ? restore.error instanceof ImportError
      ? `Restore failed: ${restore.error.issues.join("; ")}`
      : restore.error instanceof Error
        ? restore.error.message
        : "Restore failed"
    : null;

  return (
    <div
      role="alert"
      className="glass fixed right-4 bottom-4 z-20 flex max-w-sm flex-col gap-3 rounded-2xl p-4"
    >
      <p className="text-foreground text-sm">
        A backup from {new Date(offer.exportedAt).toLocaleString()} is available. Restore your
        shortcuts and settings?
      </p>
      {detail && <p className="text-destructive text-sm">{detail}</p>}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(RESTORE_DISMISSED_KEY, offer.file);
            } catch {
              // Storage unavailable: the notice hides for this page load only.
            }
            setDismissedFile(offer.file);
          }}
          className={`rounded-lg border border-border bg-foreground/[0.04] px-3 py-1.5 text-foreground text-sm transition-colors hover:bg-foreground/[0.08] ${focusRing}`}
        >
          Dismiss
        </button>
        <button
          type="button"
          onClick={() => {
            if (restore.isPending) return;
            restore.mutate(offer.file);
          }}
          aria-disabled={restore.isPending}
          className={`rounded-lg bg-accent/90 px-3 py-1.5 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent aria-disabled:cursor-wait aria-disabled:opacity-40 ${focusRing}`}
        >
          {restore.isPending ? "Restoring…" : "Restore"}
        </button>
      </div>
    </div>
  );
}
