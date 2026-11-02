/**
 * Bun passes its server as `c.env.server`; `timeout(req, 0)` lifts the 10 s idle
 * timeout for one request. Same mechanism as `/api/system/choose-folder`.
 */
export function disableIdleTimeout(env: unknown, req: Request): void {
  const server = (env as { server?: { timeout?: (r: Request, s: number) => void } } | undefined)
    ?.server;
  server?.timeout?.(req, 0);
}
