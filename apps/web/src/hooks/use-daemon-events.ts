import type {
  NowPlayingState,
  PortyxConfig,
  ServicesResponse,
  ShortcutsResponse,
  WeatherState,
} from "@shared";
import { useQueryClient } from "@tanstack/react-query";
import { useUiStore } from "@web/store/ui";
import { useEffect } from "react";

/**
 * Subscribe to the daemon's `/api/events` SSE channel and fold pushed state into
 * the TanStack Query cache, so the dashboard updates live without polling. The
 * daemon emits the current config + services on connect (and on every change),
 * which lands under the same query keys the widgets read. EventSource reconnects
 * on its own if the daemon restarts. Mount once, at the app root.
 */
export function useDaemonEvents(): void {
  const queryClient = useQueryClient();
  const setTheme = useUiStore((s) => s.setTheme);
  const setConnected = useUiStore((s) => s.setConnected);

  useEffect(() => {
    // No EventSource in non-browser environments (e.g. the test renderer) — skip.
    if (typeof EventSource === "undefined") return;
    const source = new EventSource("/api/events");

    // Parse one frame's `data`, ignoring it if malformed: a single bad/truncated
    // frame must never throw out of the listener and silently drop the channel.
    const on = <T>(type: string, apply: (data: T) => void) =>
      source.addEventListener(type, (event) => {
        let data: T;
        try {
          data = JSON.parse((event as MessageEvent).data) as T;
        } catch {
          return;
        }
        apply(data);
      });

    on<PortyxConfig>("config", (config) => {
      queryClient.setQueryData<PortyxConfig>(["config"], config);
      setTheme(config.settings.theme);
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
    on<WeatherState>("weather", (data) =>
      queryClient.setQueryData<WeatherState>(["weather"], data),
    );

    // Track connection state for the offline indicator. EventSource reconnects on
    // its own after an error; `onopen` fires again on a successful reconnect.
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);

    return () => source.close();
  }, [queryClient, setTheme, setConnected]);
}
