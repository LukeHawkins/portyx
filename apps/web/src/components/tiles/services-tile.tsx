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
import { cn } from "@web/lib/utils";
import { Check, ChevronRight, Folder, Pencil, Pin, PinOff, Plus, Server } from "lucide-react";
import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from "react";

/**
 * The localhost services rail (left column): a live, scannable list of what's
 * listening on this Mac, pushed over SSE (DESIGN.md §8). Each row is a status
 * dot · name · `:port` · ONLINE/OFFLINE; offline rows are dimmed, not hidden.
 * Hover reveals pin / rename / group / unpin; the header `+` pins a service by port.
 * Services sharing a `group` are collapsed into an accordion, hidden by default.
 */
export function ServicesTile({ style, className }: { style?: CSSProperties; className?: string }) {
  const tabIndex = useTabIndex("services");
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["services"], queryFn: fetchServices });
  const services = query.data?.services ?? [];
  const online = services.filter((s) => s.online).length;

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

  const rowProps = (service: ServiceStatus) => ({
    service,
    busy: mutation.isPending,
    existingGroups,
    onPin: () => mutation.mutate(() => pinService(service.port)),
    onUnpin: () => mutation.mutate(() => unpinService(service.port)),
    onRename: (name: string | null) => mutation.mutate(() => renameService(service.port, name)),
    onGroup: (group: string | null) => mutation.mutate(() => groupService(service.port, group)),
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
  const existingGroups = [...groups.keys()];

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
                className="grid size-5 place-items-center rounded-md text-muted-foreground/80 transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <Plus className="size-3.5" />
              </button>
            </span>
          }
        />

        <div className="-mr-2 flex min-h-0 flex-1 flex-col overflow-y-auto pr-2">
          {query.isError ? (
            <Empty text="Daemon offline — retrying" />
          ) : query.isLoading ? (
            <Skeleton />
          ) : services.length === 0 ? (
            <Empty text="Nothing listening — start something on localhost" />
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
        className="group/group flex w-full items-center gap-2.5 border-border border-b py-3 text-left last:border-b-0 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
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
  existingGroups: string[];
  onPin: () => void;
  onUnpin: () => void;
  onRename: (name: string | null) => void;
  onGroup: (group: string | null) => void;
}

type EditMode = "name" | "group" | null;

function ServiceRow({ service, busy, existingGroups, onPin, onUnpin, onRename, onGroup }: ServiceRowProps) {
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
      if (trimmed && trimmed !== service.name) onRename(trimmed);
    } else if (mode === "group") {
      const next = trimmed || null;
      if (next !== (service.group ?? null)) onGroup(next);
    }
    setMode(null);
  }

  return (
    <div className="group flex items-center gap-3 border-border border-b py-3 last:border-b-0">
      <StatusDot online={service.online} />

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
            className={`truncate text-sm ${service.online ? "text-foreground" : "text-muted-foreground"}`}
            title={service.name}
          >
            {service.name}
          </span>
          <a
            href={`http://localhost:${service.port}`}
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={tabIndex}
            className="font-mono text-muted-foreground/70 text-xs transition-colors hover:text-foreground"
            onClick={(e) => e.stopPropagation()}
          >
            :{service.port}
          </a>

          <span className="ml-auto flex items-center gap-1.5">
            <RowActions
              pinned={service.pinned}
              busy={busy}
              onPin={onPin}
              onUnpin={onUnpin}
              onEdit={() => enterEdit("name")}
              onEditGroup={() => enterEdit("group")}
            />
            <span className="w-14 text-right font-medium text-[0.6rem] uppercase tracking-[0.16em] text-muted-foreground/60">
              {service.online ? "Online" : "Offline"}
            </span>
          </span>
        </>
      )}
    </div>
  );
}

/** Hover-revealed per-row controls: pin / rename / group / unpin. */
function RowActions({
  pinned,
  busy,
  onPin,
  onUnpin,
  onEdit,
  onEditGroup,
}: {
  pinned: boolean;
  busy: boolean;
  onPin: () => void;
  onUnpin: () => void;
  onEdit: () => void;
  onEditGroup: () => void;
}) {
  const tabIndex = useTabIndex("services");
  const iconButton =
    "grid size-6 place-items-center rounded-md text-muted-foreground/70 transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-40";
  return (
    <span className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 has-[:focus-visible]:opacity-100">
      {pinned ? (
        <>
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={onEdit}
            disabled={busy}
            aria-label="Rename"
            className={iconButton}
          >
            <Pencil className="size-3" />
          </button>
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={onEditGroup}
            disabled={busy}
            aria-label="Set group"
            className={iconButton}
          >
            <Folder className="size-3" />
          </button>
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={onUnpin}
            disabled={busy}
            aria-label="Unpin"
            className={iconButton}
          >
            <PinOff className="size-3" />
          </button>
        </>
      ) : (
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={onPin}
          disabled={busy}
          aria-label="Pin"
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
  const portRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    portRef.current?.focus();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = Number(port);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return;
    onSubmit(parsed, name.trim() || undefined);
  }

  const field =
    "rounded-lg border border-border bg-foreground/[0.04] px-2.5 py-1.5 text-foreground text-sm placeholder:text-muted-foreground focus-visible:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30";
  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5">
      <div className="flex gap-2">
        <input
          ref={portRef}
          value={port}
          onChange={(e) => setPort(e.target.value)}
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
      <button
        type="submit"
        className="rounded-lg bg-accent/90 px-3 py-2 font-medium text-accent-foreground text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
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
