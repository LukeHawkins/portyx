import { ensureRiceGuides } from "@daemon/services/rice-guides";
import { defaultRiceDir } from "@daemon/services/theme-service";
import { resolvePort } from "./options";

/**
 * `portyx init`: create the rice folder when it is missing and write the guides into it
 * (`AGENTS.md`, `CLAUDE.md`, `widgets/portyx.d.ts`). Safe to run again: a guide the user edited
 * stays. `port` is the daemon port the guides name. Resolves to the exit code.
 */
export async function runInit(
  riceDir: string = defaultRiceDir(),
  port: number = resolvePort([], process.env),
): Promise<number> {
  await ensureRiceGuides(riceDir, port);
  console.log(`Rice folder ready: ${riceDir}`);
  console.log(
    "Next: open this folder in your AI tool (Claude Code, Codex, Cursor), or run `portyx widget new <id>` to add a tile.",
  );
  return 0;
}
