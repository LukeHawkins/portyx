import * as LucideIcons from "lucide-react";
import type { ComponentType, SVGProps } from "react";

export type LucideIconComponent = ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;

// All Lucide icons: uppercase-named exports, excluding the *Icon alias duplicates.
export const LUCIDE_ICONS: Record<string, LucideIconComponent> = Object.fromEntries(
  Object.entries(LucideIcons).filter(([key]) => /^[A-Z]/.test(key) && !key.endsWith("Icon")),
) as Record<string, LucideIconComponent>;
