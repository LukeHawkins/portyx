import type { BackupStatus, PortyxConfig } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { IncomingThemePrompt, noteThemeIncoming } from "@web/components/incoming-theme";
import { configOf, replacedFilesNote, widgetsOffNote } from "@web/components/restore-notice";
import { scrollToWidgetsSection } from "@web/components/settings-widgets-section";
import { FolderField, validateFolder } from "@web/components/ui/folder-field";
import { focusRing, primaryBtnCls, SectionLabel } from "@web/components/ui/settings-primitives";
import {
  CONFIG_EXPORT_URL,
  fetchBackupStatus,
  ImportError,
  importConfig,
  patchConfig,
} from "@web/lib/api";
import { useRef, useState } from "react";

const secondaryBtnCls = `rounded-lg border border-border bg-foreground/[0.04] px-3 py-1.5 text-foreground text-sm transition-colors hover:bg-foreground/[0.08] ${focusRing} aria-disabled:cursor-wait aria-disabled:opacity-40`;

/** One line that says how the automatic backup is doing. */
export function backupStatusText(status: BackupStatus | undefined): string {
  if (!status) return "Checking backup…";
  if (status.error) return `Backup failed: ${status.error}`;
  if (!status.lastBackupAt) return "No backup yet";
  const when = new Date(status.lastBackupAt).toLocaleString();
  return `Last backup ${when} · ${status.count} ${status.count === 1 ? "copy" : "copies"}`;
}

/** Export, import and automatic backup of the whole config (CONFIG-BACKUP.md). */
export function SettingsBackupSection({ configData }: { configData: PortyxConfig | undefined }) {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [widgetsOff, setWidgetsOff] = useState(0);
  const [replaced, setReplaced] = useState<string | null>(null);

  const status = useQuery({ queryKey: ["backup-status"], queryFn: fetchBackupStatus });

  const savedDir = configData?.settings.backupDir ?? null;
  // The field shows the folder in use: the chosen one, else the env or default folder.
  const shownDir = savedDir ?? status.data?.dir ?? null;
  const usingDefault = savedDir === null && status.data?.isDefault === true;

  const importMutation = useMutation({
    mutationFn: importConfig,
    onSuccess: (response) => {
      queryClient.setQueryData<PortyxConfig>(["config"], configOf(response));
      noteThemeIncoming(queryClient, response);
      for (const key of ["shortcuts", "services", "backup-status", "widgets"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      setPendingFile(null);
      setIssues([]);
      setWidgetsOff(response.widgetsOff?.length ?? 0);
      setReplaced(
        response.replacedFiles?.length
          ? replacedFilesNote(response.replacedFiles.length, response.replacedDir)
          : null,
      );
      setMessage("Config imported");
    },
    onError: (err) => {
      setPendingFile(null);
      setIssues(err instanceof ImportError ? err.issues : []);
    },
  });

  const dirMutation = useMutation({
    mutationFn: patchConfig,
    onSuccess: (config) => {
      queryClient.setQueryData<PortyxConfig>(["config"], config);
      void queryClient.invalidateQueries({ queryKey: ["backup-status"] });
    },
  });

  function onFileChosen(file: File | undefined) {
    if (!file) return;
    setIssues([]);
    setMessage(null);
    setWidgetsOff(0);
    setReplaced(null);
    importMutation.reset();
    setPendingFile(file);
  }

  const importFailed = importMutation.isError;

  return (
    <div>
      <SectionLabel>Backup</SectionLabel>

      <div className="flex flex-wrap gap-2">
        {/* A plain link: the daemon sends Content-Disposition, so every browser downloads it. */}
        <a href={CONFIG_EXPORT_URL} download className={secondaryBtnCls}>
          Export
        </a>
        <button
          type="button"
          onClick={() => {
            if (importMutation.isPending) return;
            fileRef.current?.click();
          }}
          aria-disabled={importMutation.isPending}
          className={secondaryBtnCls}
        >
          Import
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          aria-label="Config file to import"
          tabIndex={-1}
          className="hidden"
          onChange={(e) => {
            onFileChosen(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {pendingFile && (
        <div
          role="alertdialog"
          aria-label="Confirm import"
          className="mt-3 rounded-lg border border-border bg-foreground/[0.04] p-3"
        >
          <p className="text-foreground text-sm">
            This replaces all shortcuts, services and settings.
          </p>
          <p className="mt-1 text-muted-foreground text-xs">
            A theme in the file waits for you to accept it, and its widgets arrive switched off.
          </p>
          <p className="mt-1 truncate text-[0.65rem] text-muted-foreground/70">
            {pendingFile.name}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setPendingFile(null)} className={secondaryBtnCls}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (importMutation.isPending) return;
                importMutation.mutate(pendingFile);
              }}
              aria-disabled={importMutation.isPending}
              className={primaryBtnCls}
            >
              {importMutation.isPending ? "Importing…" : "Replace everything"}
            </button>
          </div>
        </div>
      )}

      {importFailed && (
        <div role="alert" className="mt-3 text-destructive text-sm">
          <p>
            Import failed. Your current config is unchanged.
            {issues.length === 0 && importMutation.error instanceof Error
              ? ` ${importMutation.error.message}`
              : ""}
          </p>
          {issues.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-[0.75rem]">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {message && !importFailed && (
        <p role="status" className="mt-2 text-muted-foreground text-sm">
          {message}
        </p>
      )}
      {widgetsOff > 0 && !importFailed && (
        <div role="status" className="mt-2 flex flex-col items-start gap-2">
          <p className="text-muted-foreground text-sm">{widgetsOffNote(widgetsOff)}</p>
          <button type="button" onClick={scrollToWidgetsSection} className={secondaryBtnCls}>
            Open Widgets
          </button>
        </div>
      )}
      {replaced && !importFailed && (
        <p role="status" className="mt-2 break-all text-muted-foreground text-sm">
          {replaced}
        </p>
      )}
      {!importFailed && (
        <div className="mt-2">
          <IncomingThemePrompt />
        </div>
      )}

      <div className="mt-4">
        {/* key: remount so the field follows a folder saved elsewhere (another tab, or an import) */}
        <FolderField
          key={shownDir ?? ""}
          id="settings-backup-dir"
          label="Backup folder"
          value={shownDir}
          placeholder="Empty = the default folder"
          hint={
            usingDefault
              ? "Backups stay on this Mac. For a copy that survives a lost Mac, choose a folder in iCloud Drive."
              : undefined
          }
          validate={validateFolder}
          error={
            dirMutation.isError
              ? dirMutation.error instanceof Error
                ? dirMutation.error.message
                : "Save failed"
              : null
          }
          pending={dirMutation.isPending}
          onSave={(path) => dirMutation.mutate({ backupDir: path })}
        >
          <p role="status" className="text-[0.65rem] text-muted-foreground/70">
            {backupStatusText(status.data)}
          </p>
          {savedDir !== null && (
            <button
              type="button"
              onClick={() => dirMutation.mutate({ backupDir: null })}
              aria-disabled={dirMutation.isPending}
              className={secondaryBtnCls}
            >
              Use default
            </button>
          )}
        </FolderField>
      </div>
    </div>
  );
}
