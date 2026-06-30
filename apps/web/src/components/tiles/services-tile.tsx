import type { ServiceStatus, ServicesResponse } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FormModal } from "@web/components/ui/form-modal";
import { GlassCard, TileHeader } from "@web/components/ui/glass-card";
import { fetchServices, pinService, renameService, unpinService } from "@web/lib/api";
import { Check, Pencil, Pin, PinOff, Plus, Server, X } from "lucide-react";
import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from "react";

/**
 * The localhost services rail (left column): a live, scannable list of what's
 * listening on this Mac, pushed over SSE (DESIGN.md §8). Each row is a status
 * dot · name · `:port` · ONLINE/OFFLINE; offline rows are dimmed, not hidden.
 * Hover reveals pin / rename / unpin; the header `+` pins a service by port.
 */
export function ServicesTile({ style }: { style?: CSSProperties }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["services"], queryFn: fetchServices });
  const services = query.data?.services ?? [];
  const online = services.filter((s) => s.online).length;

  // SSE reconciles every tab, but apply the mutation's own response immediately
  // so the acting tab feels instant rather than waiting for the round-trip echo.
  const mutation = useMutation({
    mutationFn: (action: () => Promise<ServicesResponse>) => action(),
    onSuccess: (data) => queryClient.setQueryData<ServicesResponse>(["services"], data),
  });

  const [adding, setAdding] = useState(false);

  return (
    <>
      <GlassCard className="flex min-h-0 flex-col gap-4 p-6" style={style}>
        <TileHeader
          label="Localhost"
          icon={<Server className="size-3.5" />}
          trailing={
            <span className="flex items-center gap-2.5">
              <span>
                {online} / {services.length} online
              </span>
              <button
                type="button"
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
            services.map((service) => (
              <ServiceRow
                key={service.port}
                service={service}
                busy={mutation.isPending}
                onPin={() => mutation.mutate(() => pinService(service.port))}
                onUnpin={() => mutation.mutate(() => unpinService(service.port))}
                onRename={(name) => mutation.mutate(() => renameService(service.port, name))}
              />
            ))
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

interface ServiceRowProps {
  service: ServiceStatus;
  busy: boolean;
  onPin: () => void;
  onUnpin: () => void;
  onRename: (name: string) => void;
}

function ServiceRow({ service, busy, onPin, onUnpin, onRename }: ServiceRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(service.name);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus the rename field as it appears, without the disallowed autoFocus attr.
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  function commit(event: FormEvent) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (trimmed && trimmed !== service.name) onRename(trimmed);
    setEditing(false);
  }

  return (
    <div className="group flex items-center gap-3 border-border border-b py-3 last:border-b-0">
      <StatusDot online={service.online} />

      {editing ? (
        <form onSubmit={commit} className="flex flex-1 items-center gap-2">
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
            aria-label={`Rename service on port ${service.port}`}
            className="min-w-0 flex-1 rounded-md border border-accent/40 bg-foreground/[0.06] px-2 py-1 text-foreground text-sm focus-visible:outline-none"
          />
          <button
            type="submit"
            aria-label="Save name"
            // Prevent the input's blur (which cancels editing) from firing first
            // and unmounting the form before this submit can land.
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
          <span className="font-mono text-muted-foreground/70 text-xs">:{service.port}</span>

          <span className="ml-auto flex items-center gap-1.5">
            <RowActions
              pinned={service.pinned}
              busy={busy}
              onPin={onPin}
              onUnpin={onUnpin}
              onEdit={() => {
                setDraft(service.name);
                setEditing(true);
              }}
            />
            <span
              className={`w-14 text-right font-medium text-[0.6rem] uppercase tracking-[0.16em] ${service.online ? "text-accent" : "text-muted-foreground/60"}`}
            >
              {service.online ? "Online" : "Offline"}
            </span>
          </span>
        </>
      )}
    </div>
  );
}

/** Hover-revealed per-row controls: pin / rename / unpin. */
function RowActions({
  pinned,
  busy,
  onPin,
  onUnpin,
  onEdit,
}: {
  pinned: boolean;
  busy: boolean;
  onPin: () => void;
  onUnpin: () => void;
  onEdit: () => void;
}) {
  const iconButton =
    "grid size-6 place-items-center rounded-md text-muted-foreground/70 transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-40";
  return (
    <span className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
      {pinned ? (
        <>
          <button
            type="button"
            onClick={onEdit}
            disabled={busy}
            aria-label="Rename"
            className={iconButton}
          >
            <Pencil className="size-3" />
          </button>
          <button
            type="button"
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

  // The form is revealed on demand, so focus the port field as it mounts.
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
