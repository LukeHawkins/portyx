export type { AppEntry, AppsResponse } from "./apps";
export type {
  GatewaySettings,
  GeoLocation,
  PortyxConfig,
  RefreshIntervals,
  ServicePin,
  Settings,
  SettingsPatch,
  Shortcut,
  ShortcutKind,
  Theme,
} from "./config";
export type { DaemonEvent } from "./events";
export type { HealthResponse } from "./health";
export {
  NOW_PLAYING_COMMANDS,
  type NowPlayingCommand,
  type NowPlayingState,
  type NowPlayingTrack,
} from "./nowplaying";
export type { ServiceStatus, ServicesResponse } from "./services";
export type { ShortcutsResponse, ShortcutView } from "./shortcuts";
export type { TodoItem, TodosResponse } from "./todos";
export {
  type BackgroundMode,
  type BackgroundSettings,
  type ChooseFolderResponse,
  DEFAULT_BACKGROUND,
  GRADIENT_PRESETS,
  type GradientPreset,
  type WallpaperDirError,
  type WallpaperListResponse,
} from "./wallpaper";
export type {
  WeatherCurrent,
  WeatherDay,
  WeatherResponse,
  WeatherState,
} from "./weather";
