import type { ShortcutView } from "@shared";

/**
 * Built-in utility registry. Each entry maps a stable `id` (stored as the
 * shortcut's `target`) to display metadata. New utilities: add an entry here
 * and wire the modal component in `App.tsx`. No daemon changes required.
 */
export interface BuiltinUtility {
  id: string;
  name: string;
  /** Structured icon in the "lucide:<Name>" format used by the icon picker. */
  icon: string;
  description: string;
  /** The backend this tool needs. It is hidden everywhere while that backend is missing. */
  requires?: "ai";
}

export const BUILTIN_UTILITIES: readonly BuiltinUtility[] = [
  {
    id: "assistant",
    name: "AI Assistant",
    icon: "lucide:Sparkles",
    description: "Chat with the LLM gateway",
    requires: "ai",
  },
  {
    id: "meeting-notes",
    name: "Meeting Notes",
    icon: "lucide:FileText",
    description: "Turn a transcript into tidy meeting notes",
    requires: "ai",
  },
];

export function findUtility(id: string): BuiltinUtility | undefined {
  return BUILTIN_UTILITIES.find((u) => u.id === id);
}

/** The tools whose `requires` is met. With `aiAvailable` false, the AI tools are dropped. */
export function availableUtilities(aiAvailable: boolean): readonly BuiltinUtility[] {
  return BUILTIN_UTILITIES.filter((u) => u.requires !== "ai" || aiAvailable);
}

/**
 * Hide `utility` shortcuts whose tool is unavailable (never deleted from the config: they
 * come back when the backend is there). Other shortcuts, and unknown tool ids, pass through.
 */
export function visibleShortcuts<T extends Pick<ShortcutView, "kind" | "target">>(
  shortcuts: readonly T[],
  aiAvailable: boolean,
): T[] {
  const available = new Set(availableUtilities(aiAvailable).map((u) => u.id));
  return shortcuts.filter((s) => {
    if (s.kind !== "utility") return true;
    const tool = findUtility(s.target);
    return !tool || available.has(tool.id);
  });
}
