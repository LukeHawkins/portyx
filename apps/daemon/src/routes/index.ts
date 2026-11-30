export { aiRoutes } from "./ai";
export { appRoutes } from "./apps";
export { configRoutes } from "./config";
export { validateConfigExport } from "./config-import-validation";
export { ValidationError, validateSettingsPatch } from "./config-validation";
export { eventRoutes } from "./events";
export { healthRoutes } from "./health";
export { historyRoutes } from "./history";
export { validateHistoryRecord } from "./history-validation";
export { iconRoutes } from "./icons";
export { disableIdleTimeout } from "./idle-timeout";
export { locationRoutes } from "./location";
export { nowPlayingRoutes } from "./nowplaying";
export { validateNowPlayingCommand } from "./nowplaying-validation";
export { DEV_WEB_ORIGIN, requestGuard } from "./request-guard";
export {
  validatePort,
  validateServiceCreate,
  validateServicePatch,
} from "./service-validation";
export { serviceRoutes } from "./services";
export {
  validateShortcutCreate,
  validateShortcutOrder,
  validateShortcutPatch,
} from "./shortcut-validation";
export { shortcutRoutes } from "./shortcuts";
export { type SpawnFn, type SpawnResult, systemRoutes } from "./system";
export { themeRoutes } from "./theme";
export { validateTodoCreate, validateTodoPatch } from "./todo-validation";
export { todoRoutes } from "./todos";
export { updateRoutes } from "./update";
export { wallpaperRoutes } from "./wallpapers";
export { weatherRoutes } from "./weather";
export { widgetFetchRoutes } from "./widget-fetch";
export { widgetFrameRoutes, widgetRoutes } from "./widgets";
