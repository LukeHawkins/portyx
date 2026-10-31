import { DEFAULT_TAB_PRIORITY, type TabTarget, tabIndexFor } from "@shared";
import { useQuery } from "@tanstack/react-query";
import { fetchConfig } from "@web/lib/api";

/**
 * The `tabIndex` for every control in a dashboard area: its 1-based slot in
 * `settings.tabPriority`, or 0 (page order) when the area is not listed. Uses
 * DEFAULT_TAB_PRIORITY until the config loads. The one way to set a Tab order:
 * never hard-code a positive or negative `tabIndex` on a visible control.
 */
export function useTabIndex(target: TabTarget): number {
  const { data } = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  return tabIndexFor(target, data?.settings.tabPriority ?? DEFAULT_TAB_PRIORITY);
}
