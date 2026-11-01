/**
 * `portyx serve`: run the daemon in this process. The daemon module is imported
 * only here (dynamically), so `version`, `doctor` and `update` start no engines,
 * and the compiled binary registers its embedded SPA before `app.ts` loads.
 */
export async function serve(port: number): Promise<void> {
  // Check the port BEFORE the daemon loads: importing index.ts starts the backup
  // check, the weather loop and location detection. A second copy on a busy port
  // (brew services KeepAlive restarts it every few seconds) must not run them
  // against the same data folder.
  if (portBusy(port)) exitPortInUse(port);

  // index.ts reads DAEMON_PORT when it loads.
  process.env.DAEMON_PORT = String(port);
  const { default: options } = await import("../index");
  try {
    // `bun run src/index.ts` serves the default export itself; an imported module
    // is not served automatically, so bind it here.
    Bun.serve(options);
  } catch (error) {
    if ((error as { code?: string }).code === "EADDRINUSE") exitPortInUse(port);
    console.error(`portyx: could not start the server: ${(error as Error).message}`);
    process.exit(1);
  }
}

/** True when another process holds 127.0.0.1:port. The probe is released at once. */
function portBusy(port: number): boolean {
  try {
    Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response() }).stop(true);
    return false;
  } catch (error) {
    // Other bind errors fall through to Bun.serve below, which reports them.
    return (error as { code?: string }).code === "EADDRINUSE";
  }
}

function exitPortInUse(port: number): never {
  console.error(
    `portyx: port ${port} is in use. If the Homebrew service is running, use it ` +
      "(brew services list), or pick another port with --port.",
  );
  process.exit(1);
}
