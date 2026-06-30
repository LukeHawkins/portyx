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
}

export const BUILTIN_UTILITIES: readonly BuiltinUtility[] = [
  {
    id: "assistant",
    name: "AI Assistant",
    icon: "lucide:Sparkles",
    description: "Chat with the LLM gateway",
  },
  {
    id: "meeting-notes",
    name: "Meeting Notes",
    icon: "lucide:FileText",
    description: "Turn a transcript into tidy meeting notes",
  },
];

export function findUtility(id: string): BuiltinUtility | undefined {
  return BUILTIN_UTILITIES.find((u) => u.id === id);
}
