import type { PortyxConfig } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SectionLabel } from "@web/components/ui/settings-primitives";
import { ToggleRow } from "@web/components/ui/toggle-row";
import { fetchConfig, fetchWidgets, patchConfig } from "@web/lib/api";

/** The two ways to make a widget, shown with the list and in the empty state. */
function Hint() {
  return (
    <p className="mt-1.5 px-1 text-[0.65rem] text-muted-foreground/50">
      Ask your AI: &ldquo;make me a tile that &hellip;&rdquo;. Or run{" "}
      <code className="font-mono">portyx widget new &lt;id&gt;</code>.
    </p>
  );
}

/**
 * Settings > Widgets: the user widgets found in the rice folder, each with an on/off switch
 * (saved to `settings.disabledWidgets` through PATCH /api/config), its id, and the error line when
 * it cannot load. Also the widgets folder path and how to make a widget.
 */
/** The DOM id of the Widgets section, so a note can scroll Settings to it. */
export const WIDGETS_SECTION_DOM_ID = "settings-widgets";

/** Scroll the open Settings dialog to the Widgets section. A no-op when it is not on screen. */
export function scrollToWidgetsSection(): void {
  document.getElementById(WIDGETS_SECTION_DOM_ID)?.scrollIntoView?.({ block: "start" });
}

export function SettingsWidgetsSection() {
  const queryClient = useQueryClient();
  const widgets = useQuery({ queryKey: ["widgets"], queryFn: fetchWidgets });
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const list = widgets.data?.widgets ?? [];
  // The saved list leads once the config has loaded; the listed `enabled` flags cover the wait.
  const disabled =
    config.data?.settings.disabledWidgets ?? list.filter((w) => !w.enabled).map((w) => w.id);

  const save = useMutation({
    mutationFn: (next: string[]) => patchConfig({ disabledWidgets: next }),
    onSuccess: (newConfig) => {
      queryClient.setQueryData<PortyxConfig>(["config"], newConfig);
      void queryClient.invalidateQueries({ queryKey: ["widgets"] });
    },
  });

  function toggle(id: string) {
    // Send the whole saved list, also ids this list does not show yet: just after an import the
    // config arrives before the widgets, and a filter here would switch the imported widgets on.
    // The daemon prunes the ids of widgets that are gone.
    save.mutate(disabled.includes(id) ? disabled.filter((d) => d !== id) : [...disabled, id]);
  }

  return (
    <div id={WIDGETS_SECTION_DOM_ID}>
      <SectionLabel>Widgets</SectionLabel>
      {list.length === 0 ? (
        <>
          <p className="px-1 text-foreground/80 text-sm">No widgets yet.</p>
          <Hint />
        </>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {list.map((w) => (
              <div key={w.id}>
                <ToggleRow
                  label={w.manifest?.title ?? w.id}
                  checked={!disabled.includes(w.id)}
                  onToggle={() => toggle(w.id)}
                />
                <p className="px-1 font-mono text-[0.65rem] text-muted-foreground/60">{w.id}</p>
                {w.error !== null && (
                  <p className="px-1 text-[0.65rem] text-destructive">{w.error}</p>
                )}
              </div>
            ))}
          </div>
          <Hint />
        </>
      )}
      {widgets.data?.dir && (
        <p className="mt-1.5 break-all px-1 text-[0.65rem] text-muted-foreground/50">
          Folder: <code className="font-mono">{widgets.data.dir}</code>
        </p>
      )}
      {save.isError && (
        <p role="alert" className="mt-2 text-destructive text-sm">
          Could not save the widget setting. Check the daemon.
        </p>
      )}
    </div>
  );
}
