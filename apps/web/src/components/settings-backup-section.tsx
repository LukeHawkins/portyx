import type { BackupStatus, PortyxConfig } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CONFIG_EXPORT_URL,
  fetchBackupStatus,
  ImportError,
  importConfig,
  patchConfig,
} from "@web/lib/api";
import { type FormEvent, useEffect, useRef, useState } from "react";

const inputCls =
  "w-full rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-foreground text-sm placeholder:text-muted-foreground focus-visible:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30";

const secondaryBtnCls =
  "rounded-lg border border-border bg-foreground/[0.04] px-3 py-1.5 text-foreground text-sm transition-colors hover:bg-foreground/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40";

const primaryBtnCls =
  "rounded-lg bg-accent/90 px-3 py-1.5 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40";

/** One line that says how the automatic backup is doing. */
export function backupStatusText(status: BackupStatus | undefined): string {
  if (!status) return "Checking backup…";
  if (status.error) return `Backup failed: ${status.error}`;
  if (!status.dir) return "Backup is off";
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
  const [dir, setDir] = useState(configData?.settings.backupDir ?? "");
  const [dirError, setDirError] = useState<string | null>(null);

  const status = useQuery({ queryKey: ["backup-status"], queryFn: fetchBackupStatus });

  // Pick up a folder saved elsewhere (another tab, or an import).
  const savedDir = configData?.settings.backupDir ?? "";
  useEffect(() => setDir(savedDir), [savedDir]);

  const importMutation = useMutation({
    mutationFn: importConfig,
    onSuccess: (config) => {
      queryClient.setQueryData<PortyxConfig>(["config"], config);
      for (const key of ["shortcuts", "services", "backup-status"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      setPendingFile(null);
      setIssues([]);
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
    importMutation.reset();
    setPendingFile(file);
  }

  function onSaveDir(e: FormEvent) {
    e.preventDefault();
    const value = dir.trim();
    if (value && !value.startsWith("/")) {
      setDirError("Use an absolute path that starts with /");
      return;
    }
    setDirError(null);
    dirMutation.mutate({ backupDir: value || null });
  }

  const importFailed = importMutation.isError;

  return (
    <div>
      <p className="mb-3 font-medium text-[0.6rem] uppercase tracking-[0.18em] text-muted-foreground/80">
        Backup
      </p>

      <div className="flex flex-wrap gap-2">
        {/* A plain link: the daemon sends Content-Disposition, so every browser downloads it. */}
        <a href={CONFIG_EXPORT_URL} download className={secondaryBtnCls}>
          Export
        </a>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={importMutation.isPending}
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
          <p className="mt-1 truncate text-[0.65rem] text-muted-foreground/70">
            {pendingFile.name}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setPendingFile(null)} className={secondaryBtnCls}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => importMutation.mutate(pendingFile)}
              disabled={importMutation.isPending}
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

      <form onSubmit={onSaveDir} className="mt-4 flex flex-col gap-2">
        <label htmlFor="settings-backup-dir" className="text-xs font-medium text-muted-foreground">
          Backup folder
        </label>
        <input
          id="settings-backup-dir"
          value={dir}
          onChange={(e) => setDir(e.target.value)}
          placeholder="/Users/you/Cloud/portyx (empty = off)"
          className={inputCls}
        />
        {dirError && (
          <p role="alert" className="text-destructive text-sm">
            {dirError}
          </p>
        )}
        {dirMutation.isError && (
          <p role="alert" className="text-destructive text-sm">
            {dirMutation.error instanceof Error ? dirMutation.error.message : "Save failed"}
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <p role="status" className="text-[0.65rem] text-muted-foreground/70">
            {backupStatusText(status.data)}
          </p>
          <button type="submit" disabled={dirMutation.isPending} className={primaryBtnCls}>
            {dirMutation.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
