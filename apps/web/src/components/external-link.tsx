import { focusRing } from "@web/components/ui/settings-primitives";

const linkCls = `rounded-md px-2.5 py-1 font-medium text-foreground/70 text-xs transition-colors hover:bg-foreground/[0.06] hover:text-foreground ${focusRing}`;

/** The small outbound link used in the About block and on the welcome card. */
export function ExternalLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={linkCls}>
      {children}
    </a>
  );
}
