import type { WidgetManifest } from "@shared";

/**
 * What the widget fetch proxy needs from the widget store: one widget's manifest and on/off state.
 * The store (services/widget-store.ts) implements it; tests pass a fake.
 */
export interface WidgetLookup {
  get(id: string): { manifest: WidgetManifest | null; enabled: boolean } | undefined;
}
