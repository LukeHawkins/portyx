import type { PortyxConfig } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { canSave, SaveButton } from "@web/components/ui/save-button";
import { focusRing, inputCls, SectionLabel } from "@web/components/ui/settings-primitives";
import type { patchConfig } from "@web/lib/api";
import { fetchAiStatus, putAiToken } from "@web/lib/api";
import { type FormEvent, useState } from "react";

/**
 * "AI backend" group (Settings > Advanced): the gateway base URL, plus a write-only token
 * the daemon stores. The token is never pre-filled and never shown: the status line only
 * says whether one is stored. A save or removal invalidates `["ai-status"]`, so the AI tools
 * appear or disappear at once.
 */
export function AiBackendSection({
  configData,
  onPatch,
  pending,
}: {
  configData: PortyxConfig | undefined;
  onPatch: (patch: Parameters<typeof patchConfig>[0]) => void;
  pending: boolean;
}) {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ["ai-status"], queryFn: fetchAiStatus });
  const connected = status.data?.tokenSet === true;

  const [baseUrl, setBaseUrl] = useState(configData?.settings.gateway.baseUrl ?? "");
  const [token, setToken] = useState("");

  const tokenMutation = useMutation({
    mutationFn: putAiToken,
    onSuccess: () => {
      setToken("");
      return queryClient.invalidateQueries({ queryKey: ["ai-status"] });
    },
  });
  const tokenPending = tokenMutation.isPending;

  const trimmed = baseUrl.trim();
  // Empty = use the daemon's default gateway.
  const gwValid = trimmed === "" || URL.canParse(trimmed);
  const gwDirty = trimmed !== (configData?.settings.gateway.baseUrl ?? "").trim();
  const gwProblem =
    gwDirty && !gwValid ? "Enter a full URL, for example http://localhost:8787." : null;

  const trimmedToken = token.trim();
  const tokenDirty = trimmedToken !== "";

  function submitUrl(e: FormEvent) {
    e.preventDefault();
    if (!canSave({ dirty: gwDirty, valid: gwValid, pending })) return;
    onPatch({ gateway: { baseUrl: trimmed } });
  }

  function submitToken(e: FormEvent) {
    e.preventDefault();
    if (!canSave({ dirty: tokenDirty, pending: tokenPending })) return;
    tokenMutation.mutate(trimmedToken);
  }

  return (
    <div>
      <SectionLabel>AI backend</SectionLabel>
      <div className="flex flex-col gap-4">
        <form onSubmit={submitUrl} className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="settings-gateway-url" className="text-muted-foreground text-xs">
              Base URL
            </label>
            <input
              id="settings-gateway-url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="Leave empty to use local gateway"
              aria-invalid={gwProblem ? true : undefined}
              aria-describedby={gwProblem ? "settings-gateway-problem" : undefined}
              className={inputCls}
            />
          </div>
          {gwProblem && (
            <p
              id="settings-gateway-problem"
              role="alert"
              className="text-[0.65rem] text-destructive"
            >
              {gwProblem}
            </p>
          )}
          <div className="flex justify-end">
            <SaveButton dirty={gwDirty} valid={gwValid} pending={pending} />
          </div>
        </form>

        <form onSubmit={submitToken} className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="settings-ai-token" className="text-muted-foreground text-xs">
              Token
            </label>
            <input
              id="settings-ai-token"
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={connected ? "Enter a new token to replace it" : "Paste a token"}
              autoComplete="off"
              spellCheck={false}
              className={inputCls}
            />
          </div>
          <p role="status" className="text-[0.65rem] text-muted-foreground">
            {connected ? "Connected: a token is stored" : "Not connected"}
          </p>
          {tokenMutation.isError && (
            <p role="alert" className="text-[0.65rem] text-destructive">
              {tokenMutation.error instanceof Error
                ? tokenMutation.error.message
                : "AI token update failed"}
            </p>
          )}
          <div className="flex items-center justify-end gap-2">
            {connected && (
              <button
                type="button"
                onClick={() => {
                  if (tokenPending) return;
                  tokenMutation.mutate(null);
                }}
                aria-disabled={tokenPending}
                className={`rounded-md px-2 py-1 text-muted-foreground text-xs transition-colors hover:text-foreground aria-disabled:opacity-40 ${focusRing}`}
              >
                Remove token
              </button>
            )}
            <SaveButton dirty={tokenDirty} pending={tokenPending} />
          </div>
        </form>
      </div>
    </div>
  );
}
