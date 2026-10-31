import { useQueryClient } from "@tanstack/react-query";
import { recordShortcut } from "@web/lib/history";
import { useHistoryEnabled } from "@web/lib/use-history-enabled";

/**
 * Record shortcut launches and refresh the `["history"]` query once the record
 * lands (needed when the page stays open: app launch, Cmd-click, middle-click).
 * Does nothing when search history is off. `anchorProps` goes on a shortcut `<a>`: it records without touching native
 * link behaviour (no preventDefault).
 */
export function useRecordShortcut() {
  const queryClient = useQueryClient();
  const enabled = useHistoryEnabled();
  const record = (id: string): Promise<void> =>
    !enabled
      ? Promise.resolve()
      : recordShortcut(id).then(() => queryClient.invalidateQueries({ queryKey: ["history"] }));
  const anchorProps = (id: string) => ({
    onClick: () => void record(id),
    onAuxClick: (e: { button: number }) => {
      if (e.button === 1) void record(id);
    },
  });
  return { record, anchorProps };
}
