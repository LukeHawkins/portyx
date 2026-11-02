import { Dashboard } from "@web/components/dashboard";
import { RestoreNotice } from "@web/components/restore-notice";
import { Wallpaper } from "@web/components/wallpaper";
import { useApplyTheme } from "@web/hooks/use-apply-theme";
import { useDaemonEvents } from "@web/hooks/use-daemon-events";
import { useAiAvailable } from "@web/lib/use-ai-available";
import { useUiStore } from "@web/store/ui";
import { lazy, Suspense, useCallback, useState } from "react";
import { useShallow } from "zustand/react/shallow";

// Dialogs and modals load on demand, so they stay out of the first-paint bundle.
const SettingsDialog = lazy(() =>
  import("@web/components/settings-dialog").then((m) => ({ default: m.SettingsDialog })),
);
const AssistantModal = lazy(() =>
  import("@web/components/modals/assistant-modal").then((m) => ({ default: m.AssistantModal })),
);
const MeetingNotesModal = lazy(() =>
  import("@web/components/modals/meeting-notes-modal").then((m) => ({
    default: m.MeetingNotesModal,
  })),
);

const DevTools = import.meta.hot
  ? lazy(() => import("agentation").then((m) => ({ default: m.Agentation })))
  : null;

export function App() {
  useApplyTheme();
  useDaemonEvents();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const { openModal, closeModal } = useUiStore(
    useShallow((s) => ({ openModal: s.openModal, closeModal: s.closeModal })),
  );
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const aiAvailable = useAiAvailable();

  return (
    <>
      <Wallpaper />
      <RestoreNotice />
      <Dashboard onSettingsOpen={openSettings} />
      <Suspense fallback={null}>
        {settingsOpen && <SettingsDialog onClose={closeSettings} />}
        {aiAvailable && openModal === "assistant" && <AssistantModal onClose={closeModal} />}
        {aiAvailable && openModal === "meeting-notes" && <MeetingNotesModal onClose={closeModal} />}
      </Suspense>
      {import.meta.hot && DevTools && (
        <Suspense>
          <DevTools />
        </Suspense>
      )}
    </>
  );
}
