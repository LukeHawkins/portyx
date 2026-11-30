import { BrandLockup } from "@web/components/brand-mark";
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
 * `titleId` lets the modal name its dialog after the "portyx" lockup.
 */
export function AboutContent({ titleId }: { titleId?: string }) {
  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-2">
        {/* Clear space: half the x-height round the lockup. Width 224 px, above the 96 px minimum. */}
        <BrandLockup id={titleId} className="h-auto w-56 text-foreground" />
        <p className="font-mono text-muted-foreground/70 text-xs">version {__APP_VERSION__}</p>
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
