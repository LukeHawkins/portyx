import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { WIDGET_ID_PATTERN, WIDGETS_DIR } from "@shared";
import { defaultRiceDir } from "../services/theme-service";
import { scanWidgets } from "../services/widget-store";

/**
 * `portyx check`: compile and validate every widget in the rice folder, print one line per
 * widget (`ok` or the error), and return the exit code: 0 only when every widget passes.
 * Folders with a name that is not a valid widget id are reported as failures, because the
 * daemon would skip them without a word. A rice folder with no widgets passes.
 */
export async function runCheck(
  _args: string[],
  riceDir: string = defaultRiceDir(),
): Promise<number> {
  const widgets = await scanWidgets(riceDir);
  const lines: string[] = [];
  let failed = 0;
  for (const widget of widgets) {
    if (widget.error === null) {
      lines.push(`ok      ${widget.id}`);
    } else {
      failed++;
      lines.push(`error   ${widget.id}: ${widget.error}`);
    }
  }
  const entries = await readdir(join(riceDir, WIDGETS_DIR), { withFileTypes: true }).catch(
    () => [],
  );
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || WIDGET_ID_PATTERN.test(entry.name)) {
      continue;
    }
    failed++;
    lines.push(
      `error   ${entry.name}: not loaded, a widget folder name must be lowercase letters, digits and dashes, starting with a letter`,
    );
  }
  if (lines.length === 0) lines.push(`no widgets in ${join(riceDir, WIDGETS_DIR)}`);
  for (const line of lines) console.log(line);
  return failed === 0 ? 0 : 1;
}
