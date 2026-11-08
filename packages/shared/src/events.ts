import type { PortyxConfig } from "./config";
import type { NowPlayingState } from "./nowplaying";
import type { ServicesResponse } from "./services";
import type { ShortcutsResponse } from "./shortcuts";
import type { TodosResponse } from "./todos";
import type { ThemeState } from "./theme";
import type { WeatherState } from "./weather";
import type { WidgetsResponse } from "./widgets";

/**
 * Events the daemon pushes over the `/api/events` SSE channel. The `type` is the
 * SSE event name; `data` is the JSON payload. A discriminated union so adding a
 * new channel is one new member here.
 */
export type DaemonEvent =
  | { type: "config"; data: PortyxConfig }
  | { type: "services"; data: ServicesResponse }
  | { type: "shortcuts"; data: ShortcutsResponse }
  | { type: "nowplaying"; data: NowPlayingState }
  | { type: "todos"; data: TodosResponse }
  | { type: "weather"; data: WeatherState }
  | { type: "theme"; data: ThemeState }
  | { type: "widgets"; data: WidgetsResponse };
