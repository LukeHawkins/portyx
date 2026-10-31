/**
 * Keyboard Tab order contract. The user (in Settings > Keyboard) or the user's AI
 * (by editing `settings.tabPriority`) picks which dashboard areas get the first
 * Tab stops, in list order. Every other control follows in page order. Never
 * hard-code a `tabIndex` in a component: ask `useTabIndex(target)` instead.
 */

/** Dashboard areas that can take a Tab priority slot. */
export const TAB_TARGETS = [
  "search",
  "quick-launch",
  "shortcuts",
  "services",
  "todos",
  "now-playing",
  "weather",
  "controls",
] as const;
export type TabTarget = (typeof TAB_TARGETS)[number];

/** The original portyx order: search, then Quick Launch, then Shortcuts. */
export const DEFAULT_TAB_PRIORITY: readonly TabTarget[] = ["search", "quick-launch", "shortcuts"];

/** True when `value` is a list of distinct, known Tab targets. */
export function isTabPriority(value: unknown): value is TabTarget[] {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string" || !(TAB_TARGETS as readonly string[]).includes(item)) return false;
    if (seen.has(item)) return false;
    seen.add(item);
  }
  return true;
}

/**
 * The `tabIndex` for a control in `target`: its 1-based position in `priority`,
 * or 0 (page order) when the target is not listed.
 */
export function tabIndexFor(target: TabTarget, priority: readonly TabTarget[]): number {
  const position = priority.indexOf(target);
  return position === -1 ? 0 : position + 1;
}
