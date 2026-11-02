import { DaemonSync } from "@web/components/daemon-sync";
import { Dashboard } from "@web/components/dashboard";
import { FirstRunWelcome } from "@web/components/first-run-welcome";
import { HealthBanner } from "@web/components/health-banner";
import { OfflineIndicator } from "@web/components/offline-indicator";
import { RestoreNotice } from "@web/components/restore-notice";
import { Wallpaper } from "@web/components/wallpaper";
import { lazyWithReload } from "@web/lib/lazy-reload";
import { useAiAvailable } from "@web/lib/use-ai-available";
import { useUiStore } from "@web/store/ui";
import { Component, lazy, type ReactNode, Suspense, useCallback, useState } from "react";
import { useShallow } from "zustand/react/shallow";

// Dialogs and modals load on demand, so they stay out of the first-paint bundle.
const SettingsDialog = lazyWithReload(() =>
  import("@web/components/settings-dialog").then((m) => ({ default: m.SettingsDialog })),
);
const AssistantModal = lazyWithReload(() =>
  import("@web/components/modals/assistant-modal").then((m) => ({ default: m.AssistantModal })),
);
const MeetingNotesModal = lazyWithReload(() =>
  import("@web/components/modals/meeting-notes-modal").then((m) => ({
    default: m.MeetingNotesModal,
  })),
);

const DevTools = import.meta.hot
  ? lazy(() => import("agentation").then((m) => ({ default: m.Agentation })))
  : null;

/**
 * Contains a lazy modal that cannot load (after the one reload in `lazyWithReload`):
 * the modal closes and the dashboard stays on screen, never a blank page. The boundary
 * resets when `resetKey` changes, so the next open tries again.
 */
class ModalBoundary extends Component<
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
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const dismissModals = useCallback(() => {
    setSettingsOpen(false);
    closeModal();
  }, [closeModal]);
  const aiAvailable = useAiAvailable();

  return (
    <>
      <DaemonSync />
      <Wallpaper />
      <OfflineIndicator />
      <HealthBanner />
      <RestoreNotice />
      {/* Shows once on a fresh install (settings.onboarded === false). */}
      <FirstRunWelcome />
      <Dashboard onSettingsOpen={openSettings} />
      <ModalBoundary resetKey={`${settingsOpen}|${openModal}`} onFail={dismissModals}>
        <Suspense fallback={null}>
          {settingsOpen && <SettingsDialog onClose={closeSettings} />}
          {aiAvailable && openModal === "assistant" && <AssistantModal onClose={closeModal} />}
          {aiAvailable && openModal === "meeting-notes" && (
            <MeetingNotesModal onClose={closeModal} />
          )}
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
