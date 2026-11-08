import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { WIDGET_ENTRY, WIDGETS_DIR } from "@shared";
import { defaultRiceDir } from "../services/theme-service";
import { scanWidgets, widgetsOff } from "../services/widget-store";

/**
 * Text in a tile that looks like a secret. Each rule is one linear pattern. JSX `key={...}` and
 * `key="a"` do not match: a query parameter (`?key=`) or a quoted value after a secret name does.
 */
const SECRET_HINTS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  {
    name: 'a key, token or secret in a URL (such as "?key=" or "&token=")',
    pattern: /[?&](?:api[_-]?key|key|token|access[_-]?token|secret|client[_-]?secret)=/i,
  },
  {
    name: "an Authorization header or a Bearer token",
    pattern: /\bauthorization\b|\bbearer\s+[A-Za-z0-9._~+/-]{8,}/i,
  },
  {
    name: "a quoted value for a key, token, secret or password",
    pattern: /\b(?:api[_-]?key|token|secret|password|passwd)["']?\s*[:=]\s*["'`][^"'`\s]{8,}["'`]/i,
  },
];

/** The names of the secret hints found in a tile source. */
export function secretHints(source: string): string[] {
  return SECRET_HINTS.filter((hint) => hint.pattern.test(source)).map((hint) => hint.name);
}

/**
 * `portyx check`: compile and validate every widget in the rice folder, print one line per
 * widget (`ok` or the error), and return the exit code: 0 only when every widget passes.
 * Folders with a name that is not a valid widget id are listed by the scan with an error,
 * because the daemon would skip them without a word. A rice folder with no widgets passes.
 * A tile that looks like it holds a secret gets a `warn` line; a warning never fails the check.
 * The check does not type-check the tile and does not run it.
 */
export async function runCheck(
  _args: string[],
  riceDir: string = defaultRiceDir(),
  env: Record<string, string | undefined> = process.env,
): Promise<number> {
  if (widgetsOff(env)) {
    console.log("widgets are off on this Mac (PORTYX_WIDGETS=off): nothing to check");
    return 0;
  }
  const widgets = await scanWidgets(riceDir);
  const lines: string[] = [];
  let failed = 0;
  for (const widget of widgets) {
    if (widget.error === null) {
      lines.push(`ok      ${widget.id}`);
      const source = await readFile(
        join(riceDir, WIDGETS_DIR, widget.id, WIDGET_ENTRY),
        "utf8",
      ).catch(() => "");
      for (const hint of secretHints(source)) {
        lines.push(
          `warn    ${widget.id}: the tile may hold a secret (${hint}). A tile is readable in the page and travels in exports and backups`,
        );
      }
    } else {
      failed++;
      lines.push(`error   ${widget.id}: ${widget.error}`);
    }
  }
  if (lines.length === 0) lines.push(`no widgets in ${join(riceDir, WIDGETS_DIR)}`);
  for (const line of lines) console.log(line);
  return failed === 0 ? 0 : 1;
}
