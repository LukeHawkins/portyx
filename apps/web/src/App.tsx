import { useQuery } from "@tanstack/react-query";
import { Wallpaper } from "@web/components/wallpaper";
import { fetchHealth } from "@web/lib/api";
import { useUiStore } from "@web/store/ui";
import { LayoutDashboard } from "lucide-react";

export function App() {
  const theme = useUiStore((s) => s.theme);
  const health = useQuery({ queryKey: ["health"], queryFn: fetchHealth });

  const daemonStatus = health.isPending
    ? "checking…"
    : health.isError
      ? "offline"
      : `online · ${health.data.service}`;

  return (
    <>
      <Wallpaper />
      <main className="relative flex min-h-dvh flex-col items-center justify-center gap-2 text-white/90">
        <div className="flex items-center gap-3">
          <LayoutDashboard className="size-8" aria-hidden />
          <h1 className="text-3xl font-semibold tracking-tight">Portyx</h1>
        </div>
        <p className="text-sm text-white/55">
          daemon: {daemonStatus} · theme: {theme}
        </p>
      </main>
    </>
  );
}
