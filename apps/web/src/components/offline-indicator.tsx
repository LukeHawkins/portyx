import { useUiStore } from "@web/store/ui";

/**
 * A calm "Reconnecting…" pill, shown while the daemon stream is down. It is a status
 * (polite, not an alert). A short CSS delay hides a brief blip; reduced motion shows it
 * with no animation (see `.offline-pill` in index.css).
 */
export function OfflineIndicator() {
  const connected = useUiStore((s) => s.connected);
  if (connected) return null;
  return (
    <div
      role="status"
      className="offline-pill glass fixed top-4 left-1/2 z-20 -translate-x-1/2 rounded-full px-4 py-1.5 text-muted-foreground text-xs"
    >
      Reconnecting…
    </div>
  );
}
