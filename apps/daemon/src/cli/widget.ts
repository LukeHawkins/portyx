import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ensureRiceGuides } from "@daemon/services/rice-guides";
import { defaultRiceDir } from "@daemon/services/theme-service";
import { WIDGET_ENTRY, WIDGET_ID_PATTERN, WIDGET_MANIFEST, WIDGETS_DIR } from "@shared";
import { UsageError } from "./options";

/** A readable title from an id: `my-widget` becomes `My widget`. */
export function titleFromId(id: string): string {
  const words = id.replace(/-+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The starter tile: a clock, drawn with a kit component. */
export const STARTER_TILE = `import { Stat, useNow, type WidgetProps } from "portyx";

export default function Tile(props: WidgetProps) {
  const now = useNow(1000);
  return <Stat label={props.title} value={now.toLocaleTimeString()} sub="Edit tile.tsx and save." />;
}
`;

/**
 * `portyx widget new <id>`: create `<rice>/widgets/<id>/tile.tsx` and `widget.json`, and refresh
 * the guides. Refuses an existing folder. Resolves to the exit code.
 */
export async function runWidgetNew(
  args: readonly string[],
  riceDir: string = defaultRiceDir(),
): Promise<number> {
  const [sub, id, ...rest] = args;
  if (sub !== "new")
    throw new UsageError(sub ? `unknown widget command "${sub}"` : "widget needs a command: new");
  if (id === undefined) throw new UsageError("widget new needs an id");
  if (rest.length > 0) throw new UsageError(`unexpected argument "${rest[0]}"`);
  if (!WIDGET_ID_PATTERN.test(id)) {
    throw new UsageError(
      `"${id}" is not a valid id: use lowercase letters, digits and dashes, start with a letter, at most 40 characters`,
    );
  }

  const widgetsDir = join(riceDir, WIDGETS_DIR);
  const dir = join(widgetsDir, id);
  await mkdir(widgetsDir, { recursive: true, mode: 0o700 });
  try {
    // Not recursive: an existing folder (or file, or link) with this name fails here.
    await mkdir(dir, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    console.error(`portyx: ${dir} already exists. Choose another id, or edit the files there.`);
    return 1;
  }
  const tile = join(dir, WIDGET_ENTRY);
  const manifest = join(dir, WIDGET_MANIFEST);
  await writeFile(tile, STARTER_TILE, { flag: "wx", mode: 0o644 });
  await writeFile(manifest, `${JSON.stringify({ title: titleFromId(id) }, null, 2)}\n`, {
    flag: "wx",
    mode: 0o644,
  });
  await ensureRiceGuides(riceDir);

  console.log(`Created widget "${id}":`);
  console.log(`  ${tile}`);
  console.log(`  ${manifest}`);
  console.log("It shows on your dashboard now.");
  return 0;
}
