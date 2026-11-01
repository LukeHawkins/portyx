import type { PortyxConfig } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

/**
 * First-run offer: when the daemon finds a fresh config and a valid backup, ask once
 * whether to restore it. Dismiss is remembered in `localStorage` for that backup file.
 */
export function RestoreNotice() {
  const queryClient = useQueryClient();
  const [dismissedFile, setDismissedFile] = useState<string | null>(readDismissed);
  const status = useQuery({ queryKey: ["backup-status"], queryFn: fetchBackupStatus });

  const restore = useMutation({
    mutationFn: (file: string) => restoreConfig(file),
    onSuccess: (config) => {
      queryClient.setQueryData<PortyxConfig>(["config"], config);
      for (const key of ["shortcuts", "services", "backup-status"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });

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
          className="rounded-lg border border-border bg-foreground/[0.04] px-3 py-1.5 text-foreground text-sm transition-colors hover:bg-foreground/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          Dismiss
        </button>
        <button
          type="button"
          onClick={() => restore.mutate(offer.file)}
          disabled={restore.isPending}
          className="rounded-lg bg-accent/90 px-3 py-1.5 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-40"
        >
          {restore.isPending ? "Restoring…" : "Restore"}
        </button>
      </div>
    </div>
  );
}
