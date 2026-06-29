import { Dashboard } from "@web/components/dashboard";
import { ThemeToggle } from "@web/components/theme-toggle";
import { Wallpaper } from "@web/components/wallpaper";
import { useApplyTheme } from "@web/hooks/use-apply-theme";
import { useDaemonEvents } from "@web/hooks/use-daemon-events";

export function App() {
  useApplyTheme();
  useDaemonEvents();

  return (
    <>
      <Wallpaper />
      <Dashboard />
      <ThemeToggle />
    </>
  );
}
