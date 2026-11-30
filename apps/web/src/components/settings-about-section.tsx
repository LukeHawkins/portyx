import { AboutContent } from "@web/components/about-content";
import { SectionLabel } from "@web/components/ui/settings-primitives";

/** Settings > About: the same content as the About modal. */
export function SettingsAboutSection() {
  return (
    <div data-testid="settings-about">
      <SectionLabel>About</SectionLabel>
      <AboutContent />
    </div>
  );
}
