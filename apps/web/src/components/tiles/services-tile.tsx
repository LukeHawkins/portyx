import type { ServiceStatus, ServicesResponse } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FormModal } from "@web/components/ui/form-modal";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import {
  fetchServices,
  groupService,
  pinService,
  renameService,
  unpinService,
} from "@web/lib/api";
import { useTabIndex } from "@web/lib/use-tab-index";
import { useUiStore } from "@web/store/ui";
import { cn } from "@web/lib/utils";
import { Check, ChevronRight, Folder, Pencil, Pin, PinOff, Plus, Server } from "lucide-react";
import {
  type CSSProperties,
  type FormEvent,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { focusRing } from "@web/components/ui/settings-primitives";

/**
 * The localhost services rail (left column): a live, scannable list of what's
 * listening on this Mac, pushed over SSE (DESIGN.md §8). Each row is a status
 * dot · name · `:port` · ONLINE/OFFLINE; offline rows are dimmed, not hidden.
 * Hover reveals pin / rename / group / unpin; the header `+` pins a service by port.
 * Services sharing a `group` are collapsed into an accordion, hidden by default.
 * By default only web servers (ports that answered HTTP) and pinned services show;
 * "Show all ports" lists the rest, and the choice is kept in `localStorage`.
 */
export const SHOW_ALL_PORTS_KEY = "portyx.showAllPorts";

function readShowAll(): boolean {
  try {
    return localStorage.getItem(SHOW_ALL_PORTS_KEY) === "1";
  } catch {
    return false;
  }
}

export function ServicesTile({ style, className }: { style?: CSSProperties; className?: string }) {
  const tabIndex = useTabIndex("services");
  const queryClient = useQueryClient();
  const connected = useUiStore((st) => st.connected);
  const query = useQuery({ queryKey: ["services"], queryFn: fetchServices });
  const allServices = query.data?.services ?? [];
  const [showAll, setShowAll] = useState(readShowAll);
  const services = showAll ? allServices : allServices.filter((s) => s.http !== false || s.pinned);
  const hiddenCount = allServices.length - services.length;
  const online = services.filter((s) => s.online).length;

  function toggleShowAll() {
    const next = !showAll;
    setShowAll(next);
    try {
      localStorage.setItem(SHOW_ALL_PORTS_KEY, next ? "1" : "0");
    } catch {
      // Storage is blocked: the choice lasts for this page only.
    }
  }

  const mutation = useMutation({
    mutationFn: (action: () => Promise<ServicesResponse>) => action(),
    onSuccess: (data) => queryClient.setQueryData<ServicesResponse>(["services"], data),
  });

  const [adding, setAdding] = useState(false);
  // Groups that the user has manually opened. All groups start collapsed.
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());

  function toggleGroup(name: string) {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  // Stable callbacks (keyed by port) so memoised rows skip re-rendering on every SSE event.
  const { mutate } = mutation;
  const onPin = useCallback((port: number) => mutate(() => pinService(port)), [mutate]);
  const onUnpin = useCallback((port: number) => mutate(() => unpinService(port)), [mutate]);
  const onRename = useCallback(
    (port: number, name: string | null) => mutate(() => renameService(port, name)),
    [mutate],
  );
  const onGroup = useCallback(
    (port: number, group: string | null) => mutate(() => groupService(port, group)),
    [mutate],
  );
  const busy = mutation.isPending;
  const rowProps = (service: ServiceStatus) => ({
    service,
    busy,
    connected,
    existingGroups,
    onPin,
    onUnpin,
    onRename,
    onGroup,
  });

  // Partition into named groups (shown first) then ungrouped, preserving daemon sort order.
  const ungrouped: ServiceStatus[] = [];
  const groups = new Map<string, ServiceStatus[]>();
  for (const s of services) {
    if (s.group) {
      if (!groups.has(s.group)) groups.set(s.group, []);
      groups.get(s.group)!.push(s);
    } else {
      ungrouped.push(s);
    }
  }
  const groupsKey = [...groups.keys()].join("\u0000");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the joined key is the stable identity of the list
  const existingGroups = useMemo(() => (groupsKey ? groupsKey.split("\u0000") : []), [groupsKey]);

  return (
    <>
      <GlassCard className={cn("flex min-h-0 flex-col gap-4 p-6", className)} style={style}>
        <TileHeader
          label="Localhost"
          icon={<Server className="size-3.5" />}
          trailing={
            <span className="flex items-center gap-2.5">
              <span>
                {online} / {services.length}
              </span>
              <button
                type="button"
                tabIndex={tabIndex}
                onClick={() => setAdding(true)}
                aria-label="Pin a service by port"
                className={`grid size-5 place-items-center rounded-md text-muted-foreground/80 transition-colors hover:bg-foreground/[0.06] hover:text-foreground ${focusRing}`}
              >
                <Plus className="size-3.5" />
              </button>
            </span>
          }
        />

        <div className="-mr-2 flex min-h-0 flex-1 flex-col overflow-y-auto pr-2">
          {query.isError ? (
            <Empty text="Daemon offline. Retrying…" />
          ) : query.isLoading ? (
            <Skeleton />
          ) : services.length === 0 ? (
            <Empty
              text={
                hiddenCount > 0
                  ? "No web servers running. Other ports are hidden"
                  : "Nothing listening. Start something on localhost"
              }
            />
          ) : (
            <>
              {[...groups.entries()].map(([name, members]) => (
                <ServiceGroup
                  key={name}
                  name={name}
                  members={members}
                  open={openGroups.has(name)}
                  onToggle={() => toggleGroup(name)}
                  rowProps={rowProps}
                />
              ))}
              {ungrouped.map((service) => (
                <ServiceRow key={service.port} {...rowProps(service)} />
              ))}
            </>
          )}
          {(hiddenCount > 0 || showAll) && (
            <button
              type="button"
              tabIndex={tabIndex}
              onClick={toggleShowAll}
              aria-pressed={showAll}
              className={`mt-2 self-start rounded-md px-1 py-0.5 text-muted-foreground/70 text-xs transition-colors hover:text-foreground ${focusRing}`}
            >
              {showAll ? "Show web servers only" : "Show all ports"}
            </button>
          )}
        </div>
      </GlassCard>

      {adding && (
        <FormModal title="Pin Service" onClose={() => setAdding(false)}>
          <AddServiceForm
            onSubmit={(port, name) => {
              mutation.mutate(() => pinService(port, name));
              setAdding(false);
            }}
          />
        </FormModal>
      )}
    </>
  );
}

/** A collapsible group of services — collapsed by default. */
function ServiceGroup({
  name,
  members,
  open,
  onToggle,
  rowProps,
}: {
  name: string;
  members: ServiceStatus[];
  open: boolean;
  onToggle: () => void;
  rowProps: (s: ServiceStatus) => ServiceRowProps;
}) {
  const tabIndex = useTabIndex("services");
  const onlineCount = members.filter((s) => s.online).length;
  return (
    <div>
      <button
        type="button"
        tabIndex={tabIndex}
        onClick={onToggle}
        aria-expanded={open}
        className={`group/group flex w-full items-center gap-2.5 border-border border-b py-3 text-left last:border-b-0 hover:text-foreground ${focusRing}`}
      >
        <ChevronRight
          className={`size-3 shrink-0 text-muted-foreground/60 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
        />
        <Folder className="size-3.5 shrink-0 text-muted-foreground/60" />
        <span className="truncate text-muted-foreground text-sm">{name}</span>
        <span className="ml-auto font-mono text-muted-foreground/50 text-xs">
          {onlineCount}/{members.length}
        </span>
      </button>
      {open &&
        members.map((service) => (
          <div key={service.port} className="pl-5">
            <ServiceRow {...rowProps(service)} />
          </div>
        ))}
    </div>
  );
}

interface ServiceRowProps {
  service: ServiceStatus;
  busy: boolean;
  /** The live feed is up. While it is down the online state is stale, so the row says Unknown. */
  connected: boolean;
  existingGroups: string[];
  onPin: (port: number) => void;
  onUnpin: (port: number) => void;
  onRename: (port: number, name: string | null) => void;
  onGroup: (port: number, group: string | null) => void;
}

type EditMode = "name" | "group" | null;

/**
 * Rows compare by value: every SSE push builds new `service` objects, so reference
 * equality never holds. Compare only the fields a row shows or acts on.
 */
export function serviceRowPropsEqual(a: ServiceRowProps, b: ServiceRowProps): boolean {
  const x = a.service;
  const y = b.service;
  return (
    x.port === y.port &&
    x.name === y.name &&
    x.online === y.online &&
    x.pinned === y.pinned &&
    x.group === y.group &&
    a.busy === b.busy &&
    a.connected === b.connected &&
    a.onPin === b.onPin &&
    a.onUnpin === b.onUnpin &&
    a.onRename === b.onRename &&
    a.onGroup === b.onGroup &&
    a.existingGroups.length === b.existingGroups.length &&
    a.existingGroups.every((g, i) => g === b.existingGroups[i])
  );
}

export const ServiceRow = memo(function ServiceRow({ service, busy, connected, existingGroups, onPin, onUnpin, onRename, onGroup }: ServiceRowProps) {
  const tabIndex = useTabIndex("services");
  const [mode, setMode] = useState<EditMode>(null);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (mode) inputRef.current?.focus();
  }, [mode]);

  function enterEdit(m: EditMode) {
    setDraft(m === "name" ? (service.name ?? "") : (service.group ?? ""));
    setMode(m);
  }

  function commit(event: FormEvent) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (mode === "name") {
      if (trimmed && trimmed !== service.name) onRename(service.port, trimmed);
    } else if (mode === "group") {
      const next = trimmed || null;
      if (next !== (service.group ?? null)) onGroup(service.port, next);
    }
    setMode(null);
  }

  return (
    <div className="group flex items-center gap-3 border-border border-b py-3 last:border-b-0">
      <StatusDot online={connected && service.online} />

      {mode ? (
        <form onSubmit={commit} className="flex flex-1 items-center gap-2">
          <input
            ref={inputRef}
            list={mode === "group" && existingGroups.length > 0 ? `groups-${service.port}` : undefined}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => setMode(null)}
            onKeyDown={(e) => e.key === "Escape" && setMode(null)}
            placeholder={mode === "group" ? "Group (empty to clear)" : undefined}
            aria-label={
              mode === "name"
                ? `Rename service on port ${service.port}`
                : `Set group for port ${service.port}`
            }
            className="min-w-0 flex-1 rounded-md border border-accent/40 bg-foreground/[0.06] px-2 py-1 text-foreground text-sm placeholder:text-muted-foreground/50 focus-visible:outline-none"
          />
          {mode === "group" && existingGroups.length > 0 && (
            <datalist id={`groups-${service.port}`}>
              {existingGroups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          )}
          <button
            type="submit"
            aria-label="Save"
            onMouseDown={(e) => e.preventDefault()}
            className="grid size-6 place-items-center rounded-md text-muted-foreground hover:text-accent"
          >
            <Check className="size-3.5" />
          </button>
        </form>
      ) : (
        <>
          <span
            className={`truncate text-sm ${connected && service.online ? "text-foreground" : "text-muted-foreground"}`}
            title={service.name}
          >
            {service.name}
          </span>
          <a
            href={`http://localhost:${service.port}`}
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={tabIndex}
            aria-label={`Open ${service.name} (port ${service.port})`}
            className="font-mono text-muted-foreground/70 text-xs transition-colors hover:text-foreground"
            onClick={(e) => e.stopPropagation()}
          >
            :{service.port}
          </a>

          <span className="ml-auto flex items-center gap-1.5">
            <RowActions
              name={service.name}
              pinned={service.pinned}
              busy={busy}
              onPin={() => onPin(service.port)}
              onUnpin={() => onUnpin(service.port)}
              onEdit={() => enterEdit("name")}
              onEditGroup={() => enterEdit("group")}
            />
            <span className="w-14 text-right font-medium text-[0.6rem] uppercase tracking-[0.16em] text-muted-foreground/60">
              {!connected ? "Unknown" : service.online ? "Online" : "Offline"}
            </span>
          </span>
        </>
      )}
    </div>
  );
}, serviceRowPropsEqual);

/** Hover-revealed per-row controls: pin / rename / group / unpin. */
function RowActions({
  name,
  pinned,
  busy,
  onPin,
  onUnpin,
  onEdit,
  onEditGroup,
}: {
  name: string;
  pinned: boolean;
  busy: boolean;
  onPin: () => void;
  onUnpin: () => void;
  onEdit: () => void;
  onEditGroup: () => void;
}) {
  const tabIndex = useTabIndex("services");
  const iconButton =
    `grid size-6 place-items-center rounded-md text-muted-foreground/70 transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 ${focusRing} aria-disabled:opacity-40`;
  return (
    <span className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 has-[:focus-visible]:opacity-100">
      {pinned ? (
        <>
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={() => {
              if (!busy) onEdit();
            }}
            aria-disabled={busy}
            aria-label={`Rename ${name}`}
            className={iconButton}
          >
            <Pencil className="size-3" />
          </button>
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={() => {
              if (!busy) onEditGroup();
            }}
            aria-disabled={busy}
            aria-label={`Set group for ${name}`}
            className={iconButton}
          >
            <Folder className="size-3" />
          </button>
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={() => {
              if (!busy) onUnpin();
            }}
            aria-disabled={busy}
            aria-label={`Unpin ${name}`}
            className={iconButton}
          >
            <PinOff className="size-3" />
          </button>
        </>
      ) : (
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={() => {
            if (!busy) onPin();
          }}
          aria-disabled={busy}
          aria-label={`Pin ${name}`}
          className={iconButton}
        >
          <Pin className="size-3" />
        </button>
      )}
    </span>
  );
}

/** The accent-lit online dot, or a dim dot when offline (DESIGN.md §4). */
function StatusDot({ online }: { online: boolean }) {
  return (
    <span
      aria-hidden
      className={
        online
          ? "size-2 shrink-0 rounded-full bg-accent shadow-[0_0_8px_-1px_var(--accent)]"
          : "size-2 shrink-0 rounded-full bg-muted-foreground/35"
      }
    />
  );
}

/** Inline "pin by port" form: a numeric port plus an optional name. */
function AddServiceForm({ onSubmit }: { onSubmit: (port: number, name?: string) => void }) {
  const [port, setPort] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = Number(port);
    if (port.trim() === "" || !Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
      setError("Enter a port number from 1 to 65535");
      return;
    }
    setError(null);
    onSubmit(parsed, name.trim() || undefined);
  }

  const field =
    `rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-foreground text-sm placeholder:text-muted-foreground focus-visible:border-accent/40 ${focusRing}`;
  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5">
      <div className="flex gap-2">
        <input
          data-autofocus
          value={port}
          onChange={(e) => setPort(e.target.value)}
          aria-invalid={error ? true : undefined}
          inputMode="numeric"
          placeholder="Port"
          aria-label="Port"
          className={`${field} w-24`}
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name (optional)"
          aria-label="Name (optional)"
          className={`${field} min-w-0 flex-1`}
        />
      </div>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
      <button
        type="submit"
        className={`rounded-lg bg-accent/90 px-3 py-2 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent ${focusRing}`}
      >
        Pin
      </button>
    </form>
  );
}

/** Quiet, inviting empty/offline state (DESIGN.md §7). */
function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-muted-foreground/70 text-sm">{text}</p>;
}

/** Faint placeholder rows while the first snapshot loads. */
function Skeleton() {
  return (
    <div className="flex flex-col">
      {[0, 1, 2, 3, 4].map((n) => (
        <div
          key={n}
          className="flex items-center gap-3 border-border border-b py-3 last:border-b-0"
        >
          <span className="size-2 shrink-0 rounded-full bg-foreground/[0.07]" />
          <span className="h-3 w-24 rounded bg-foreground/[0.07]" />
          <span className="ml-auto h-3 w-10 rounded bg-foreground/[0.05]" />
        </div>
      ))}
    </div>
  );
}
