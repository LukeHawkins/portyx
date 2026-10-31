import { isAbsoluteFolderPath } from "@shared";
import { useMutation } from "@tanstack/react-query";
import { focusRing, inputCls } from "@web/components/ui/settings-primitives";
import { chooseFolder } from "@web/lib/api";
import { type FormEvent, type ReactNode, useState } from "react";

/**
 * A folder path field: text input plus a native "Choose…" button. Enter saves the typed path.
 * An empty field saves `null`. Remount it (`key`) to follow a value saved elsewhere.
 */
export function FolderField({
  id,
  label,
  value,
  placeholder,
  hint,
  validate,
  error: outerError,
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
  onSave: (path: string | null) => void;
  /** Extra form content under the field, for example a submit button. */
  children?: ReactNode;
}) {
  const [text, setText] = useState(value ?? "");
  const [error, setError] = useState<string | null>(null);

  function save(next: string | null) {
    const problem = validate?.(next) ?? null;
    setError(problem);
    if (problem) return;
    onSave(next);
  }

  const choose = useMutation({
    mutationFn: chooseFolder,
    onSuccess: ({ path }) => {
      if (path === null) return; // cancelled: do nothing
      setText(path);
      save(path);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not open the folder dialog."),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save(text.trim() || null);
  }

  const shown = error ?? outerError ?? null;

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-muted-foreground text-xs">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          spellCheck={false}
          className={inputCls}
        />
        <button
          type="button"
          onClick={() => choose.mutate()}
          disabled={choose.isPending}
          className={`shrink-0 rounded-lg border border-border bg-foreground/[0.06] px-3 py-1.5 font-medium text-foreground text-sm transition-colors hover:bg-foreground/10 disabled:opacity-40 ${focusRing}`}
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
      {children}
    </form>
  );
}

/** The `validate` rule for a settings folder: the same shared check the daemon applies. */
export function validateFolder(path: string | null): string | null {
  if (path === null || isAbsoluteFolderPath(path)) return null;
  return 'Use an absolute path that starts with / and has no ".." part';
}
