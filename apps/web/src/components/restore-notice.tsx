import type { PortyxConfig, RestoreResponse } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { IncomingThemePrompt, noteThemeIncoming } from "@web/components/incoming-theme";
import { OPEN_SETTINGS_EVENT } from "@web/components/tiles/weather-tile";
import { focusRing } from "@web/components/ui/settings-primitives";
import { fetchBackupStatus, fetchTheme, ImportError, restoreConfig } from "@web/lib/api";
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

/** The ending every widgets-off note shares, so the notice can tell it from other notes. */
const WIDGETS_OFF_END = "Settings > Widgets.";

/** The note for widgets that came with an import or a restore. They start off, as they are code. */
export function widgetsOffNote(count: number): string {
  return count === 1
    ? `1 widget came with this setup. It is code, so it is off until you turn it on in ${WIDGETS_OFF_END}`
    : `${count} widgets came with this setup. They are code, so they are off until you turn them on in ${WIDGETS_OFF_END}`;
}

/**
 * The note for local rice files that an import or restore replaced. The daemon keeps a copy of
 * each in `dir` first. `dir` is absent only when the daemon sent no folder.
 */
export function replacedFilesNote(count: number, dir: string | undefined): string {
  const where = dir ? ` in ${dir}` : "";
  return count === 1
    ? `Your 1 file was kept as a copy${where}`
    : `Your ${count} files were kept as copies${where}`;
}

/** The config inside an import or restore answer, without the fields that only carry notes. */
export function configOf(response: RestoreResponse): PortyxConfig {
  const {
    restoreNotes: _notes,
    widgetsOff: _widgetsOff,
    replacedFiles: _replacedFiles,
    replacedDir: _replacedDir,
    themeIncoming: _themeIncoming,
    ...config
  } = response;
  return config;
}

/** The Settings section id that `OPEN_SETTINGS_EVENT` can open at (`detail: { section }`). */
export const WIDGETS_SECTION = "widgets";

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
  if (config.widgetsOff?.length) notes.push(widgetsOffNote(config.widgetsOff.length));
  if (config.replacedFiles?.length) {
    notes.push(replacedFilesNote(config.replacedFiles.length, config.replacedDir));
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
      queryClient.setQueryData<string[]>(RESTORE_NOTES_KEY, restoreNotes(response));
      queryClient.setQueryData<PortyxConfig>(["config"], configOf(response));
      noteThemeIncoming(queryClient, response);
      for (const key of ["shortcuts", "services", "backup-status", "widgets"]) {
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
  // A held theme waits for the user, also after a reload, until Use or Discard.
  const theme = useQuery({ queryKey: ["theme"], queryFn: fetchTheme, retry: false });
  const themeWaits = theme.data?.incoming === true;

  if ((notes.data?.length || themeWaits) && !notesClosed) {
    return (
      <div
        role="status"
        className="glass fixed right-4 bottom-4 z-20 flex max-w-sm flex-col gap-3 rounded-2xl p-4"
      >
        {notes.data?.length ? (
          <p className="text-foreground text-sm">Your backup is restored.</p>
        ) : null}
        {notes.data?.map((n) => (
          <p key={n} className="text-muted-foreground text-sm">
            {n}
          </p>
        ))}
        <IncomingThemePrompt />
        <div className="flex justify-end gap-2">
          {notes.data?.some((n) => n.endsWith(WIDGETS_OFF_END)) && (
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { section: WIDGETS_SECTION } }),
                );
                setNotesClosed(true);
              }}
              className={`rounded-lg border border-border bg-foreground/[0.04] px-3 py-1.5 text-foreground text-sm transition-colors hover:bg-foreground/[0.08] ${focusRing}`}
            >
              Open Widgets
            </button>
          )}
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
