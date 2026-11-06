#!/usr/bin/env bun
/**
 * Print the finished Homebrew formula for a release tag.
 *
 *   bun ops/update-formula.ts v0.1.0                    print Formula/portyx.rb to stdout
 *   bun ops/update-formula.ts v0.1.0 --out Formula/portyx.rb [--force]
 *   bun ops/update-formula.ts v0.1.0 --file ./portyx-0.1.0-darwin-arm64.tar.gz
 *
 * It downloads the public release asset (or reads `--file`), computes the sha256,
 * and renders `packaging/homebrew/portyx.rb` with the new `url` and `sha256`.
 * It never overwrites an existing `--out` file without `--force`.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";

const REPO = "LukeHawkins/portyx";
const TEMPLATE = join(import.meta.dir, "..", "packaging", "homebrew", "portyx.rb");

/** `v1.2.3` or `1.2.3` to `1.2.3`. Throws on anything else. */
export function parseTag(tag: string): string {
  const version = tag.replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.]+)?$/.test(version)) throw new Error(`Bad tag "${tag}". Use vX.Y.Z.`);
  return version;
}

export function assetName(version: string): string {
  return `portyx-${version}-darwin-arm64.tar.gz`;
}

export function assetUrl(version: string, repo: string = REPO): string {
  return `https://github.com/${repo}/releases/download/v${version}/${assetName(version)}`;
}

export function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Put the release `url` and `sha256` into the formula template. */
export function renderFormula(template: string, url: string, sha256: string): string {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error("sha256 must be 64 lowercase hex characters.");
  const urlLine = /^(\s*)url ".*"$/m;
  const shaLine = /^(\s*)sha256 ".*"$/m;
  if (!urlLine.test(template) || !shaLine.test(template)) throw new Error("The template has no url or sha256 line.");
  return template.replace(urlLine, `$1url "${url}"`).replace(shaLine, `$1sha256 "${sha256}"`);
}

async function main(argv: string[]): Promise<number> {
  const args = [...argv];
  const take = (flag: string): string | undefined => {
    const i = args.indexOf(flag);
    if (i < 0) return undefined;
    const value = args[i + 1];
    if (!value) throw new Error(`${flag} needs a value.`);
    args.splice(i, 2);
    return value;
  };
  const file = take("--file");
  const out = take("--out");
  const forceIndex = args.indexOf("--force");
  const force = forceIndex >= 0;
  if (force) args.splice(forceIndex, 1);
  const tag = args[0];
  if (!tag || args.length > 1) {
    console.error("Usage: bun ops/update-formula.ts <tag> [--file <tarball>] [--out <path>] [--force]");
    return 2;
  }
  const version = parseTag(tag);
  const url = assetUrl(version);

  if (out && existsSync(out) && !force) {
    console.error(`${out} exists. Use --force to overwrite it.`);
    return 1;
  }

  let bytes: Uint8Array;
  if (file) {
    bytes = new Uint8Array(await Bun.file(file).arrayBuffer());
  } else {
    const response = await fetch(url);
    if (!response.ok) {
      console.error(`Download failed: ${response.status} ${url}. Is the repo public and the release published?`);
      return 1;
    }
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  const sha256 = sha256Hex(bytes);
  const formula = renderFormula(await Bun.file(TEMPLATE).text(), url, sha256);

  if (out) {
    await Bun.write(out, formula);
    console.error(`Wrote ${out} (sha256 ${sha256}).`);
  } else {
    process.stdout.write(formula);
  }
  return 0;
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
