import { useApplyTheme } from "@web/hooks/use-apply-theme";
import { useDaemonEvents } from "@web/hooks/use-daemon-events";

/**
 * Runs the daemon sync hooks (SSE stream, config + theme queries, theme class) and
 * renders nothing. A sibling of the page, not a parent: a config or theme change
 * re-renders only this empty component, never the dashboard tree.
 */
export function DaemonSync(): null {
  useDaemonEvents();
  useApplyTheme();
  return null;
}
