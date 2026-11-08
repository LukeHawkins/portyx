import { ensureRiceGuides } from "@daemon/services/rice-guides";
import { defaultRiceDir } from "@daemon/services/theme-service";

/**
 * `portyx init`: create the rice folder when it is missing and write the guides into it
 * (`AGENTS.md`, `CLAUDE.md`, `widgets/portyx.d.ts`). Safe to run again: a guide the user edited
 * stays. Resolves to the exit code.
 */
export async function runInit(riceDir: string = defaultRiceDir()): Promise<number> {
  await ensureRiceGuides(riceDir);
  console.log(`Rice folder ready: ${riceDir}`);
  console.log(
    "Next: open this folder in your AI tool (Claude Code, Codex, Cursor), or run `portyx widget new <id>` to add a tile.",
  );
  return 0;
}
