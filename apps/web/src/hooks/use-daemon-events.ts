import type {
  NowPlayingState,
  PortyxConfig,
  ServicesResponse,
  ShortcutsResponse,
  ThemeState,
  TodosResponse,
  WeatherState,
  WidgetsResponse,
} from "@shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchConfig, fetchTheme } from "@web/lib/api";
import { syncConfigToStore } from "@web/lib/config-sync";
import { applyUserTheme } from "@web/lib/user-theme";
import { useUiStore } from "@web/store/ui";
import { useEffect } from "react";

/**
 * Subscribe to the daemon's `/api/events` SSE channel and fold pushed state into
 * the TanStack Query cache, so the dashboard updates live without polling. The
 * daemon emits the current config + services on connect (and on every change),
 * which lands under the same query keys the widgets read. Mount once, through
 * `<DaemonSync />` (a sibling of the page, so config changes do not re-render it).
 *
 * The connection is held **only while the tab is visible**. The daemon stops
 * every monitor once its last SSE client disconnects, so closing the stream when
 * this new-tab page is backgrounded is what actually idles the server — it stops
 * spawning `lsof`/`media-control` for a tab nobody is looking at. Re-showing the
 * tab reconnects, and the daemon re-emits full current state on connect.
 */
export function useDaemonEvents(): void {
  const queryClient = useQueryClient();

  // Initial load (and any refetch): config.json is the source of truth for the synced
  // UI prefs. SSE frames below apply the same sync for live changes from other tabs.
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  useEffect(() => {
    if (config.data) void syncConfigToStore(config.data, queryClient);
  }, [config.data, queryClient]);

  // The user theme file (~/.config/portyx/theme.css). The first paint uses the static
  // link in index.html; this state sets its version. Failure leaves the link as is.
  const theme = useQuery({ queryKey: ["theme"], queryFn: fetchTheme, retry: false });
  useEffect(() => {
    if (theme.data) applyUserTheme(theme.data);
  }, [theme.data]);

  const setConnected = useUiStore((s) => s.setConnected);

  useEffect(() => {
    // No EventSource in non-browser environments (e.g. the test renderer) — skip.
    if (typeof EventSource === "undefined") return;

    let source: EventSource | null = null;

    const connect = () => {
      if (source) return;
      const es = new EventSource("/api/events");
      source = es;

      // Parse one frame's `data`, ignoring it if malformed: a single bad/truncated
      // frame must never throw out of the listener and silently drop the channel.
      const on = <T>(type: string, apply: (data: T) => void) =>
        es.addEventListener(type, (event) => {
          let data: T;
          try {
            data = JSON.parse((event as MessageEvent).data) as T;
          } catch {
            return;
          }
          apply(data);
        });

      on<PortyxConfig>("config", (config) => {
        const prev = queryClient.getQueryData<PortyxConfig>(["config"]);
        queryClient.setQueryData<PortyxConfig>(["config"], config);
        // A folder change (from any tab) makes the cached image list stale.
        if (prev && prev.settings.wallpapersDir !== config.settings.wallpapersDir) {
          void queryClient.invalidateQueries({ queryKey: ["wallpapers"] });
        }
        void syncConfigToStore(config, queryClient);
      });
      on<ServicesResponse>("services", (data) =>
        queryClient.setQueryData<ServicesResponse>(["services"], data),
      );
      on<ShortcutsResponse>("shortcuts", (data) =>
        queryClient.setQueryData<ShortcutsResponse>(["shortcuts"], data),
      );
      on<NowPlayingState>("nowplaying", (data) =>
        queryClient.setQueryData<NowPlayingState>(["nowplaying"], data),
      );
      on<TodosResponse>("todos", (data) =>
        queryClient.setQueryData<TodosResponse>(["todos"], data),
      );
      on<ThemeState>("theme", (data) => {
        queryClient.setQueryData<ThemeState>(["theme"], data);
        applyUserTheme(data);
      });
      on<WeatherState>("weather", (data) =>
        queryClient.setQueryData<WeatherState>(["weather"], data),
      );
      on<WidgetsResponse>("widgets", (data) =>
        queryClient.setQueryData<WidgetsResponse>(["widgets"], data),
      );

      // Track connection state for the offline indicator. EventSource reconnects
      // on its own after an error; `onopen` fires again on a successful reconnect.
      // Each (re)open also refreshes what the daemon can change while the stream was down:
      // the AI status (tools appear once it is back) and the health warnings.
      es.onopen = () => {
        setConnected(true);
        void queryClient.invalidateQueries({ queryKey: ["ai-status"] });
        void queryClient.invalidateQueries({ queryKey: ["health"] });
      };
      es.onerror = () => setConnected(false);
    };

    const disconnect = () => {
      source?.close();
      source = null;
    };

    // Tab-visibility gate: closes the SSE stream while hidden (the lever that
    // idles the daemon). Also sets a `data-tab-hidden` root attribute — a cheap,
    // general "tab hidden" marker for any motion that wants to pause off-screen
    // (the wallpaper is now static, and the clock sweep pauses via its own
    // visibility listener, so nothing reads it today).
    const sync = () => {
      if (document.hidden) {
        disconnect();
        document.documentElement.dataset.tabHidden = "";
      } else {
        delete document.documentElement.dataset.tabHidden;
        connect();
      }
    };

    sync();
    document.addEventListener("visibilitychange", sync);

    return () => {
      document.removeEventListener("visibilitychange", sync);
      delete document.documentElement.dataset.tabHidden;
      disconnect();
    };
  }, [queryClient, setConnected]);
}
