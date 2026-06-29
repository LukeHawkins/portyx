import { useUiStore } from "@web/store/ui";
import { LayoutDashboard } from "lucide-react";

export function App() {
  const theme = useUiStore((s) => s.theme);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background text-foreground">
      <div className="flex items-center gap-3">
        <LayoutDashboard className="size-8" aria-hidden />
        <h1 className="text-3xl font-semibold tracking-tight">Portyx</h1>
        <span className="text-sm text-muted-foreground">({theme})</span>
      </div>
    </main>
  );
}
