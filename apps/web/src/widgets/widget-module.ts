import { WIDGET_MODULE_PREFIX } from "@shared";
import type { WidgetProps } from "@web/widgets/kit";
import { type ComponentType, useEffect, useState } from "react";

type Importer = (url: string) => Promise<unknown>;

/** The one place that runs `import()`: same origin only, no eval and no blob URLs (CSP). */
let importer: Importer = (url) => import(/* @vite-ignore */ url);

/** Test seam: replace the module import. Pass null to restore the real one. */
export function setWidgetImporter(next: Importer | null): void {
  importer = next ?? ((url) => import(/* @vite-ignore */ url));
}

/** Import one compiled widget module and return its default export (a React component). */
export async function loadWidgetComponent(url: string): Promise<ComponentType<WidgetProps>> {
  if (!url.startsWith(WIDGET_MODULE_PREFIX)) {
    throw new Error("The widget module address is not valid.");
  }
  // The compiled module reads React and the kit from the window when it runs. The kit is its own
  // chunk, loaded here: the built-in dashboard paints without it.
  const { installWidgetKit } = await import("@web/widgets/kit");
  installWidgetKit();
  let mod: unknown;
  try {
    mod = await importer(url);
  } catch (e) {
    throw new Error(`The widget could not load: ${e instanceof Error ? e.message : String(e)}`);
  }
  const component = (mod as { default?: unknown } | null)?.default;
  if (typeof component !== "function" && (typeof component !== "object" || component === null)) {
    throw new Error("The widget has no default export. Export a component from tile.tsx.");
  }
  return component as ComponentType<WidgetProps>;
}

export type WidgetModuleState =
  | { status: "loading" }
  | { status: "ready"; Component: ComponentType<WidgetProps> }
  | { status: "error"; message: string };

/**
 * Load the module at `url`, and load it again when `url` changes (the daemon puts a new content
 * hash in it on every file change). The previous component stays on screen until the new one is
 * ready, so a save does not flash the tile. `url` null loads nothing.
 */
export function useWidgetModule(url: string | null): WidgetModuleState {
  const [state, setState] = useState<WidgetModuleState>({ status: "loading" });

  useEffect(() => {
    if (url === null) return;
    let alive = true;
    loadWidgetComponent(url).then(
      (Component) => alive && setState({ status: "ready", Component }),
      (e: unknown) =>
        alive && setState({ status: "error", message: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      alive = false;
    };
  }, [url]);

  return state;
}
