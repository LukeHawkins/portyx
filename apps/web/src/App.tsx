import { Dashboard } from "@web/components/dashboard";
import { AssistantModal } from "@web/components/modals/assistant-modal";
import { MeetingNotesModal } from "@web/components/modals/meeting-notes-modal";
import { RestoreNotice } from "@web/components/restore-notice";
import { SettingsDialog } from "@web/components/settings-dialog";
import { Wallpaper } from "@web/components/wallpaper";
import { useApplyTheme } from "@web/hooks/use-apply-theme";
import { useDaemonEvents } from "@web/hooks/use-daemon-events";
import { useAiAvailable } from "@web/lib/use-ai-available";
import { useUiStore } from "@web/store/ui";
import { lazy, Suspense, useState } from "react";

const DevTools = import.meta.hot
  ? lazy(() => import("agentation").then((m) => ({ default: m.Agentation })))
  : null;

export function App() {
  useApplyTheme();
  useDaemonEvents();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const { openModal, closeModal } = useUiStore();
  const aiAvailable = useAiAvailable();

  return (
    <>
      <Wallpaper />
      <RestoreNotice />
      <Dashboard onSettingsOpen={() => setSettingsOpen(true)} />
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {aiAvailable && openModal === "assistant" && <AssistantModal onClose={closeModal} />}
      {aiAvailable && openModal === "meeting-notes" && <MeetingNotesModal onClose={closeModal} />}
      {import.meta.hot && DevTools && (
        <Suspense>
          <DevTools />
        </Suspense>
      )}
    </>
  );
}
