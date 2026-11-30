import {
  DEFAULT_LOOK,
  type GradientPreset,
  LOOKS,
  type LookId,
  lookOf,
  type PortyxConfig,
  type SettingsPatch,
} from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BrandLockup } from "@web/components/brand-mark";
import { ExternalLink } from "@web/components/external-link";
import { LookPicker } from "@web/components/look-picker";
import { useRestoreBackup } from "@web/components/restore-notice";
import { SwatchCheck } from "@web/components/settings-background-section";
import { CitySearch } from "@web/components/settings-location-section";
import { ModalDialog } from "@web/components/ui/modal-dialog";
import { focusRing, inputCls, primaryBtnCls } from "@web/components/ui/settings-primitives";
import { fetchBackupStatus, fetchConfig, fetchHealth, patchConfig } from "@web/lib/api";
import { GRADIENT_CSS, GRADIENT_LABELS } from "@web/lib/backgrounds";
import { detectMyLocation, saveLocation } from "@web/lib/location-api";
import { useUiStore } from "@web/store/ui";
import { MapPin } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

/**
 * Event name the first-run card fires for "Add your first shortcut". The shortcuts tile listens
 * with `window.addEventListener("portyx:add-shortcut", open)` and opens its Add Shortcut form.
 * The card fires it after it has closed, so the two dialogs never stack.
 */
export const ADD_SHORTCUT_EVENT = "portyx:add-shortcut";

const secondaryBtnCls = `rounded-lg border border-border px-3 py-1.5 text-foreground/80 text-sm transition-colors hover:bg-foreground/[0.06] aria-disabled:opacity-40 ${focusRing}`;

/** The gradients offered on the card. `mist` is the light-theme partner of `midnight`. */
const SWATCHES: GradientPreset[] = ["midnight", "dusk", "aurora", "mist"];

/**
 * One-time welcome card for a fresh install. Shows once, while `settings.onboarded === false`.
 * One screen, no wizard: name, location (city search or "Detect my location"), a background
 * swatch, and a call to action to add a first shortcut. Done, Skip, Escape and the first-shortcut
 * button all PATCH `onboarded: true`. Nothing is sent to an IP lookup service until the user asks.
 */
export function FirstRunWelcome() {
  const config = useQuery({ queryKey: ["config"], queryFn: fetchConfig });
  const health = useQuery({ queryKey: ["health"], queryFn: fetchHealth, retry: false });
  const settings = config.data?.settings;
  if (settings?.onboarded !== false) return null;
  // Wait for the health answer: a read-only folder must never flash the card first.
  if (health.isPending) return null;
  // Read-only data folder: "onboarded" can never be saved, so the card would return on every load.
  if (health.data?.warnings?.some((w) => w.code === "config_read_only")) return null;
  return <WelcomeCard config={config.data as PortyxConfig} />;
}

function WelcomeCard({ config }: { config: PortyxConfig }) {
  const settings = config.settings;
  const queryClient = useQueryClient();
  const theme = useUiStore((s) => s.theme);
  const titleId = useId();
  const nameId = useId();
  const [name, setName] = useState(settings.displayName ?? "");
  const connected = useUiStore((s) => s.connected);
  const backup = useQuery({ queryKey: ["backup-status"], queryFn: fetchBackupStatus });
  const restoreOffer = backup.data?.restore ?? null;
  const restore = useRestoreBackup();
  // The user asked for the shortcut form. A ref, not state: the config update can unmount this
  // card before React runs a state-driven effect, and the event must still fire on unmount.
  const addAfter = useRef(false);
  useEffect(
    () => () => {
      if (addAfter.current) window.dispatchEvent(new CustomEvent(ADD_SHORTCUT_EVENT));
    },
    [],
  );
  // The look. Balanced is pre-selected for a new user (no list yet: nothing was chosen; an explicit empty
  // list is Full and is kept). A config that already has a list keeps its own; "custom" (a list that matches no
  // look) stays as it is until the user picks one.
  const [look, setLook] = useState<LookId | "custom">(
    settings.hiddenTiles !== undefined ? lookOf(settings.hiddenTiles) : DEFAULT_LOOK,
  );
  // The tiles the chosen look hides. Without the Shortcuts tile nothing listens for the add event.
  const hiddenNow: readonly string[] =
    look === "custom" ? (settings.hiddenTiles ?? []) : LOOKS[look];
  const canAddShortcut = !hiddenNow.includes("shortcuts");
  const setPreview = useUiStore((s) => s.setPreviewHiddenTiles);
  // Show the chosen look behind the card now; it is saved with Done or Skip.
  useEffect(() => {
    setPreview(look === "custom" ? null : [...LOOKS[look]]);
  }, [look, setPreview]);
  useEffect(() => () => setPreview(null), [setPreview]);
  // A fade at the bottom edge shows only while more content is below the fold.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const updateMore = useCallback(() => {
    const el = bodyRef.current;
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    updateMore();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateMore);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    return () => ro.disconnect();
  }, [updateMore]);
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);

  const bg = settings.background;
  const painted = (theme === "light" && bg.lightGradient) || bg.gradient;

  const store = (c: PortyxConfig) => queryClient.setQueryData<PortyxConfig>(["config"], c);

  const pick = useMutation({
    mutationFn: saveLocation,
    onSuccess: (c) => {
      store(c);
      void queryClient.invalidateQueries({ queryKey: ["weather"] });
      setPlaceLabel(c.settings.location.label);
    },
  });

  const detect = useMutation({
    mutationFn: async () => {
      const c = await detectMyLocation();
      // One lookup, as the user asked. Do not keep following the IP address at each start.
      return c.settings.location.auto === true ? patchConfig({ location: { auto: false } }) : c;
    },
    onSuccess: (c) => {
      store(c);
      void queryClient.invalidateQueries({ queryKey: ["weather"] });
      setPlaceLabel(c.settings.location.label);
    },
  });

  const swatch = useMutation({
    mutationFn: (id: GradientPreset) =>
      patchConfig({ background: { mode: "gradient", gradient: id, lightGradient: null } }),
    onSuccess: store,
  });

  const finish = useMutation({
    mutationFn: (_: { addShortcut: boolean }) => {
      const patch: SettingsPatch = { onboarded: true };
      const trimmed = name.trim();
      if (trimmed !== (settings.displayName ?? "").trim()) patch.displayName = trimmed;
      if (look !== "custom" && look !== lookOf(settings.hiddenTiles)) {
        patch.hiddenTiles = [...LOOKS[look]];
      }
      return patchConfig(patch);
    },
    onSuccess: store,
    // A failed save must not leave the shortcut form queued for a later unmount.
    onError: () => {
      addAfter.current = false;
    },
  });
  const finishWith = (addShortcut: boolean) => {
    if (finish.isPending) return;
    addAfter.current = addShortcut;
    finish.mutate({ addShortcut });
  };

  const skip = () => finishWith(false);
  const error = (m: { isError: boolean; error: unknown }) =>
    m.isError ? (m.error instanceof Error ? m.error.message : "Something went wrong.") : null;
  const problems = [error(detect), error(swatch), error(finish), error(restore)].filter(
    Boolean,
  ) as string[];

  return (
    <ModalDialog
      titleId={titleId}
      onClose={skip}
      className="flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-background!"
    >
      {/* The body scrolls inside the card (200% zoom); the footer stays put so Skip and Done are always reachable. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={bodyRef}
          onScroll={updateMore}
          data-testid="welcome-body"
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-8 pt-7 pb-5"
        >
          <header className="flex flex-col gap-3">
            {/* Clear space: half the x-height round the lockup. Width 160 px, above the 96 px minimum. */}
            <BrandLockup className="h-auto w-40 text-foreground" />
            <div className="flex flex-col gap-1.5">
              <h2
                id={titleId}
                className="font-display text-2xl text-foreground leading-tight tracking-tight"
              >
                Welcome. Make it yours.
              </h2>
              <p className="text-foreground/70 text-sm leading-snug">
                Your homepage, made by asking. Free, open source, and yours alone: no account, no
                tracking.
              </p>
              <p className="text-muted-foreground text-sm leading-snug">
                A few quick choices. You can change all of them later in Settings.
              </p>
            </div>
          </header>

          {!connected && (
            <p role="status" className="text-muted-foreground text-xs">
              Reconnecting…
            </p>
          )}

          <div className="flex flex-col gap-2">
            <p className="text-muted-foreground text-xs">Pick a look</p>
            <LookPicker value={look} onChange={setLook} />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor={nameId} className="text-muted-foreground text-xs">
              Your name
            </label>
            <input
              id={nameId}
              data-autofocus
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Alex"
              autoComplete="off"
              className={inputCls}
            />
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-muted-foreground text-xs">Your city, for the weather</p>
            {placeLabel && (
              <p role="status" className="flex items-center gap-1.5 text-foreground/80 text-sm">
                <MapPin className="size-3.5" aria-hidden />
                {placeLabel}
              </p>
            )}
            <CitySearch
              onPick={(r) => pick.mutate(r)}
              pending={pick.isPending}
              pickError={error(pick)}
            />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button
                type="button"
                onClick={() => {
                  if (detect.isPending) return;
                  detect.mutate();
                }}
                aria-disabled={detect.isPending}
                className={`rounded-lg border border-border px-3 py-1.5 text-foreground/80 text-sm transition-colors hover:bg-foreground/[0.06] aria-disabled:opacity-40 ${focusRing}`}
              >
                {detect.isPending ? "Detecting…" : "Detect my location"}
              </button>
              <p className="text-[0.65rem] text-muted-foreground/70">
                Sends one request to an IP lookup service. You can also skip this.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-muted-foreground text-xs">Background</p>
            <div className="flex flex-wrap gap-2">
              {SWATCHES.map((id) => (
                <div key={id} className="flex flex-col items-center gap-1">
                  <button
                    type="button"
                    aria-label={`${GRADIENT_LABELS[id]} gradient`}
                    aria-pressed={painted === id}
                    title={GRADIENT_LABELS[id]}
                    onClick={() => painted !== id && swatch.mutate(id)}
                    className={`relative h-12 w-[4.5rem] rounded-lg border-2 transition-[border-color,box-shadow] ${focusRing} ${
                      painted === id
                        ? "border-foreground/70 ring-2 ring-foreground/25"
                        : "border-border hover:border-foreground/40"
                    }`}
                    style={{ background: GRADIENT_CSS[id] }}
                  >
                    {painted === id && <SwatchCheck />}
                  </button>
                  <span aria-hidden className="text-[0.65rem] text-muted-foreground">
                    {GRADIENT_LABELS[id]}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-[0.65rem] text-muted-foreground/70">
              Use my own image folder later in Settings.
            </p>
          </div>

          {problems.map((p) => (
            <p key={p} role="alert" className="text-destructive text-xs">
              {p}
            </p>
          ))}
        </div>
        {more && (
          <div
            aria-hidden
            data-testid="welcome-fade"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-background to-transparent"
          />
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-3 border-t border-border px-8 py-4">
        <div className="-ml-2.5 flex flex-wrap items-center gap-x-1 gap-y-1">
          <span className="px-2.5 text-muted-foreground/70 text-xs">Made by Luke Hawkins</span>
          <ExternalLink href="https://lukehawkins.eu">lukehawkins.eu ↗</ExternalLink>
          <ExternalLink href="https://github.com/LukeHawkins/portyx">GitHub ↗</ExternalLink>
        </div>
        {restoreOffer && (
          <button
            type="button"
            onClick={() => {
              if (restore.isPending) return;
              restore.mutate(restoreOffer.file);
            }}
            aria-disabled={restore.isPending}
            className={primaryBtnCls}
          >
            {restore.isPending
              ? "Restoring…"
              : `Restore your backup from ${new Date(restoreOffer.exportedAt).toLocaleDateString()}`}
          </button>
        )}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={skip}
            aria-disabled={finish.isPending}
            className={`-ml-2 rounded-md px-2 py-1 text-muted-foreground text-sm transition-colors hover:text-foreground ${focusRing}`}
          >
            Skip
          </button>
          <div className="flex items-center gap-3">
            {canAddShortcut && (
              <button
                type="button"
                onClick={() => finishWith(true)}
                aria-disabled={finish.isPending}
                className={restoreOffer ? secondaryBtnCls : primaryBtnCls}
              >
                Add your first shortcut
              </button>
            )}
            <button
              type="button"
              onClick={() => finishWith(false)}
              aria-disabled={finish.isPending}
              className={`-mr-2 rounded-md px-2 py-1 font-medium text-foreground/80 text-sm transition-colors hover:text-foreground ${focusRing}`}
            >
              {finish.isPending ? "Saving…" : "Done"}
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
