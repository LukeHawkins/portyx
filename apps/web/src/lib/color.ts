/** A plain hex colour (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`). The one pattern for the web app. */
export const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Is this a plain hex colour? Colours reach inline CSS, so nothing else may pass. */
export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR.test(value);
}
