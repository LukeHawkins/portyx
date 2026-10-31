/** Longest folder path the daemon accepts. */
export const FOLDER_PATH_MAX = 1024;

/**
 * The one rule for a folder path typed or chosen in settings (`backupDir`,
 * `wallpapersDir`): absolute (starts with `/`), no NUL byte, 1 to 1024 characters,
 * and no `..` segment. Pure, so the daemon and the web use the same check.
 */
export function isAbsoluteFolderPath(value: string): boolean {
  if (value.length < 1 || value.length > FOLDER_PATH_MAX) return false;
  if (!value.startsWith("/") || value.includes("\0")) return false;
  return !value.split("/").includes("..");
}
