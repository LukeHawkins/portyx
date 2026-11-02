import { iconSvgUrl, parseIcon } from "@shared";
import { cn } from "@web/lib/utils";

interface DaemonIconProps {
  /** Structured icon string: `"si:<slug>"` or `"lucide:<Name>"`. */
  icon: string;
  /** Size and colour classes, e.g. `size-6 text-foreground/75`. */
  className?: string;
  /** Fires when the daemon cannot serve the icon. */
  onError?: () => void;
}

/**
 * Renders a daemon-resolved icon; the browser bundles no icon catalog.
 * - `si`: an `<img>` of `/api/icons/si/<slug>.svg`. The daemon bakes the brand colour into the SVG.
 * - `lucide`: a CSS mask of `/api/icons/lucide/<Name>.svg` filled with `currentColor`, so
 *   the theme text colour still applies (an `<img>` cannot inherit `currentColor`).
 * Both are same-origin URLs, so they load under CSP `img-src 'self'`.
 * Returns null when `icon` is not a structured icon.
 */
export function DaemonIcon({ icon, className, onError }: DaemonIconProps) {
  const parsed = parseIcon(icon);
  if (!parsed) return null;
  const url = iconSvgUrl(parsed.set, parsed.name);
  if (parsed.set === "si") {
    return (
      <img
        src={url}
        alt=""
        draggable={false}
        className={cn("shrink-0", className)}
        onError={onError}
      />
    );
  }
  const mask = `url("${url}")`;
  return (
    <span
      aria-hidden
      data-icon-mask={url}
      className={cn("inline-block shrink-0 bg-current", className)}
      style={{
        maskImage: mask,
        WebkitMaskImage: mask,
        maskSize: "contain",
        WebkitMaskSize: "contain",
        maskRepeat: "no-repeat",
        WebkitMaskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskPosition: "center",
      }}
    >
      {/* A mask cannot report a missing icon: a hidden, browser-cached probe of the same URL can. */}
      <img src={url} alt="" hidden onError={onError} />
    </span>
  );
}
