import { DaemonSync } from "@web/components/daemon-sync";
import { Dashboard } from "@web/components/dashboard";
import { FirstRunWelcome } from "@web/components/first-run-welcome";
import { HealthBanner } from "@web/components/health-banner";
import { OfflineIndicator } from "@web/components/offline-indicator";
import { RestoreNotice } from "@web/components/restore-notice";
import { OPEN_SETTINGS_EVENT } from "@web/components/tiles/weather-tile";
import { UpdateNotice } from "@web/components/update-notice";
import { Wallpaper } from "@web/components/wallpaper";
import { lazyWithReload } from "@web/lib/lazy-reload";
import { useAiAvailable } from "@web/lib/use-ai-available";
import { useUiStore } from "@web/store/ui";
import { Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";

// Dialogs and modals load on demand, so they stay out of the first-paint bundle.
const loaders = {
  Settings: () =>
    import("@web/components/settings-dialog").then((m) => ({ default: m.SettingsDialog })),
  Assistant: () =>
    import("@web/components/modals/assistant-modal").then((m) => ({ default: m.AssistantModal })),
  MeetingNotes: () =>
    import("@web/components/modals/meeting-notes-modal").then((m) => ({
      default: m.MeetingNotesModal,
    })),
};
const buildLazy = () => ({
  Settings: lazyWithReload(loaders.Settings),
  Assistant: lazyWithReload(loaders.Assistant),
  MeetingNotes: lazyWithReload(loaders.MeetingNotes),
});
// `React.lazy` caches a rejected import for good. After a failure, `rebuildLazy` swaps in
// fresh components, so the next open runs the import again instead of replaying the error.
let modals = buildLazy();
export function rebuildLazy() {
  modals = buildLazy();
}
/** The current lazy components (test seam). */
export const currentModals = () => modals;

const DevTools = import.meta.hot
  ? lazy(() => import("agentation").then((m) => ({ default: m.Agentation })))
  : null;

/**
 * Contains a lazy modal that cannot load (after the one reload in `lazyWithReload`):
 * the modal closes and the dashboard stays on screen, never a blank page. The boundary
 * resets when `resetKey` changes. The failed `lazy()` component is cached as rejected,
 * so `onFail` must also call `rebuildLazy`: only then does the next open try the import again.
 */
export class ModalBoundary extends Component<
  { children: ReactNode; resetKey: string; onFail: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("portyx: a dialog failed to load", error);
    this.props.onFail();
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey)
      this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function App() {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { openModal, closeModal } = useUiStore(
    useShallow((s) => ({ openModal: s.openModal, closeModal: s.closeModal })),
  );
  const [settingsSection, setSettingsSection] = useState<string | undefined>();
  const openSettings = useCallback(() => {
    setSettingsSection(undefined);
    setSettingsOpen(true);
  }, []);
  // The open-settings event may name a section (`detail: { section }`), for example "widgets".
  const openSettingsFromEvent = useCallback((e: Event) => {
    const section = (e as CustomEvent<{ section?: string } | null>).detail?.section;
    setSettingsSection(typeof section === "string" ? section : undefined);
    setSettingsOpen(true);
  }, []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const dismissModals = useCallback(() => {
    rebuildLazy();
    setSettingsOpen(false);
    closeModal();
  }, [closeModal]);
  const aiAvailable = useAiAvailable();
  useEffect(() => {
    window.addEventListener(OPEN_SETTINGS_EVENT, openSettingsFromEvent);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, openSettingsFromEvent);
  }, [openSettingsFromEvent]);
  const { Settings, Assistant, MeetingNotes } = modals;

  return (
    <>
      <DaemonSync />
      <Wallpaper />
      <OfflineIndicator />
      <HealthBanner />
      <RestoreNotice />
      <UpdateNotice />
      {/* Shows once on a fresh install (settings.onboarded === false). */}
      <FirstRunWelcome />
      <Dashboard onSettingsOpen={openSettings} />
      <ModalBoundary resetKey={`${settingsOpen}|${openModal}`} onFail={dismissModals}>
        <Suspense fallback={null}>
          {settingsOpen && <Settings onClose={closeSettings} section={settingsSection} />}
          {aiAvailable && openModal === "assistant" && <Assistant onClose={closeModal} />}
          {aiAvailable && openModal === "meeting-notes" && <MeetingNotes onClose={closeModal} />}
        </Suspense>
      </ModalBoundary>
      {import.meta.hot && DevTools && (
        <Suspense>
          <DevTools />
        </Suspense>
      )}
    </>
  );
}
