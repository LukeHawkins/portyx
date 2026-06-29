import { Dashboard } from "@web/components/dashboard";
import { ThemeToggle } from "@web/components/theme-toggle";
import { Wallpaper } from "@web/components/wallpaper";
import { useApplyTheme } from "@web/hooks/use-apply-theme";

export function App() {
  useApplyTheme();

  return (
    <>
      <Wallpaper />
      <Dashboard />
      <ThemeToggle />
    </>
  );
}
