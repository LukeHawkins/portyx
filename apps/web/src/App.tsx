import { ControlsStrip } from "@web/components/controls-strip";
import { Dashboard } from "@web/components/dashboard";
import { SettingsDialog } from "@web/components/settings-dialog";
import { Wallpaper } from "@web/components/wallpaper";
import { useApplyTheme } from "@web/hooks/use-apply-theme";
import { useDaemonEvents } from "@web/hooks/use-daemon-events";
import { Agentation } from "agentation";
import { useState } from "react";

export function App() {
  useApplyTheme();
  useDaemonEvents();

  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <>
      <Wallpaper />
      <Dashboard />
      <ControlsStrip onSettingsOpen={() => setSettingsOpen(true)} />
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {import.meta.env.DEV && <Agentation />}
    </>
  );
}
