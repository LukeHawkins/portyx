import { createContext } from "react";

/**
 * The id of the widget being rendered. `WidgetTile` provides it; `useFetchJson` (in the widget kit)
 * reads it. It lives here, not in `kit.tsx`, so the dashboard can render a widget tile without
 * loading the kit: the kit loads only when the first widget module does (after the first paint).
 */
export const WidgetIdContext = createContext<string>("");
