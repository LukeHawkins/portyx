import { isAbsoluteFolderPath } from "@shared";
import { useMutation } from "@tanstack/react-query";
import { canSave, SaveButton } from "@web/components/ui/save-button";
import { focusRing, inputCls } from "@web/components/ui/settings-primitives";
import { chooseFolder } from "@web/lib/api";
import { type FormEvent, type ReactNode, useState } from "react";

/**
 * A folder path field: text input, a native "Choose…" button and a Save button. Save (and Enter)
 * work only for a changed, valid path with no save in flight (`canSave`). A chosen folder saves
 * at once. An empty field saves `null`. Remount it (`key`) to follow a value saved elsewhere.
 */
export function FolderField({
  id,
  label,
  value,
  placeholder,
  hint,
  validate,
  error: outerError,
  pending = false,
  onSave,
  children,
}: {
  id: string;
  label: string;
  /** The saved folder. Null = empty field. */
  value: string | null;
  placeholder?: string;
  /** A muted help line under the field. */
  hint?: string;
  /** Return an error text to block a save, else null. Runs on typed paths and chosen paths. */
  validate?: (path: string | null) => string | null;
  /** An error from the caller (for example a failed save). */
  error?: string | null;
  /** A save started by the caller is in flight. FolderField also blocks a repeat of the path it just sent. */
  pending?: boolean;
  onSave: (path: string | null) => void;
  /** Extra content beside the Save button, for example a status line. */
  children?: ReactNode;
}) {
  const [text, setText] = useState(value ?? "");
  const [chooseError, setChooseError] = useState<string | null>(null);
  // The path just sent. Blocks a repeat save while the caller's save is in flight.
  const [sent, setSent] = useState<string | null | undefined>(undefined);

  const next = text.trim() || null;
  const dirty = next !== (value?.trim() || null) && (next !== sent || !!outerError);
  const problem = validate?.(next) ?? null;
  // Show the validation text only once the user has changed something.
  const shownProblem = dirty ? problem : null;

  function save(path: string | null) {
    if (validate?.(path)) return;
    setSent(path);
    onSave(path);
  }

  const choose = useMutation({
    mutationFn: chooseFolder,
    onSuccess: ({ path }) => {
      if (path === null) return; // cancelled: do nothing
      setText(path);
      const bad = validate?.(path) ?? null;
      setChooseError(bad);
      if (!bad && path !== (value?.trim() || null)) save(path);
    },
    onError: (e) =>
      setChooseError(e instanceof Error ? e.message : "Could not open the folder dialog."),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSave({ dirty, valid: !problem, pending })) return;
    save(next);
  }

  const shown = shownProblem ?? chooseError ?? outerError ?? null;

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-muted-foreground text-xs">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSent(undefined);
            setChooseError(null);
          }}
          placeholder={placeholder}
          spellCheck={false}
          className={inputCls}
        />
        <button
          type="button"
          onClick={() => {
            if (choose.isPending) return;
            choose.mutate();
          }}
          aria-disabled={choose.isPending}
          className={`shrink-0 rounded-lg border border-border bg-foreground/[0.06] px-3 py-1.5 font-medium text-foreground text-sm transition-colors hover:bg-foreground/10 aria-disabled:cursor-wait aria-disabled:opacity-40 ${focusRing}`}
        >
          Choose…
        </button>
      </div>
      {hint && <p className="text-[0.65rem] text-muted-foreground/60">{hint}</p>}
      {shown && (
        <p role="alert" className="text-destructive text-xs">
          {shown}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <div>{children}</div>
        <SaveButton dirty={dirty} valid={!problem} pending={pending} />
      </div>
    </form>
  );
}

/** The `validate` rule for a settings folder: the same shared check the daemon applies. */
export function validateFolder(path: string | null): string | null {
  if (path === null || isAbsoluteFolderPath(path)) return null;
  return 'Use an absolute path that starts with / and has no ".." part';
}
