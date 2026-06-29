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

  useEffect(() => {
    // No EventSource in non-browser environments (e.g. the test renderer) — skip.
    if (typeof EventSource === "undefined") return;
    const source = new EventSource("/api/events");

    source.addEventListener("config", (event) => {
      const config = JSON.parse(event.data) as PortyxConfig;
      queryClient.setQueryData<PortyxConfig>(["config"], config);
      // Unify theme with daemon config so changes from any tab converge (Phase 8).
      setTheme(config.settings.theme);
    });
    source.addEventListener("services", (event) => {
      queryClient.setQueryData<ServicesResponse>(["services"], JSON.parse(event.data));
    });
    source.addEventListener("shortcuts", (event) => {
      queryClient.setQueryData<ShortcutsResponse>(["shortcuts"], JSON.parse(event.data));
    });
    source.addEventListener("nowplaying", (event) => {
      queryClient.setQueryData<NowPlayingState>(["nowplaying"], JSON.parse(event.data));
    });
    source.addEventListener("weather", (event) => {
      queryClient.setQueryData<WeatherState>(["weather"], JSON.parse(event.data));
    });

    return () => source.close();
  }, [queryClient, setTheme]);
}
