import { focusRing } from "@web/components/ui/settings-primitives";

const linkCls = `rounded-md px-2.5 py-1 font-medium text-foreground/70 text-xs transition-colors hover:bg-foreground/[0.06] hover:text-foreground ${focusRing}`;

function ExternalLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={linkCls}>
      {children}
    </a>
  );
}

/**
 * The About content, shared by the About modal and the Settings About section.
 * `titleId` lets the modal name its dialog after the "portyx" heading.
 */
export function AboutContent({ titleId }: { titleId?: string }) {
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-1.5">
        <p
          id={titleId}
          className="font-display text-3xl text-foreground leading-none tracking-tight"
        >
          portyx
        </p>
        <p className="font-medium text-[0.6rem] text-muted-foreground/60 uppercase tracking-[0.22em]">
          v{__APP_VERSION__}
        </p>
      </div>

      <p className="text-foreground/70 text-sm leading-relaxed">
        Your homepage, made by asking. A free, open-source homepage for your Mac that you make your
        own, with your own AI or with Settings. Your settings, shortcuts and widgets stay on your
        Mac. No account, no tracking.
      </p>

      <div className="flex flex-col gap-3 border-t border-border pt-5">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground/50 text-xs">Made by Luke Hawkins</span>
          <ExternalLink href="https://lukehawkins.eu">lukehawkins.eu ↗</ExternalLink>
        </div>
        <div className="-ml-2.5 flex items-center gap-1">
          <ExternalLink href="https://github.com/LukeHawkins/portyx">GitHub ↗</ExternalLink>
          <ExternalLink href="https://github.com/LukeHawkins/portyx/blob/main/LICENSE">
            MIT licence ↗
          </ExternalLink>
        </div>
      </div>
    </div>
  );
}
