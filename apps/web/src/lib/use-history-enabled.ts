import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchConfig } from "@web/lib/api";
import { useEffect } from "react";

/**
 * Whether search history is on (`settings.searchHistory`). False until the config
 * loads, so nothing is recorded or fetched before the setting is known. When it is
 * off, any cached `["history"]` data is dropped.
 */
export function useHistoryEnabled(): boolean {
  const queryClient = useQueryClient();
  const { data: enabled = false } = useQuery({
    queryKey: ["config"],
    queryFn: fetchConfig,
    select: (config) => config.settings.searchHistory === true,
  });
  useEffect(() => {
    if (!enabled) queryClient.removeQueries({ queryKey: ["history"] });
  }, [enabled, queryClient]);
  return enabled;
}
