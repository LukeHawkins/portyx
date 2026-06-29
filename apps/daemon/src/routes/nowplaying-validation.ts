import { NOW_PLAYING_COMMANDS, type NowPlayingCommand } from "@shared";
import { ValidationError } from "./config-validation";

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Validate a `POST /api/nowplaying/control` body: `{ command }` where command is
 * one of the known transport verbs. Strict — an unknown key or verb 400s, so an
 * arbitrary string never reaches the `nowplaying-cli` shell-out.
 */
export function validateNowPlayingCommand(body: unknown): NowPlayingCommand {
  if (!isObject(body) || !("command" in body)) {
    throw new ValidationError("body must be an object with a 'command' field");
  }
  for (const key of Object.keys(body)) {
    if (key !== "command") throw new ValidationError(`unknown control field: ${key}`);
  }
  const command = body.command;
  if (typeof command !== "string" || !NOW_PLAYING_COMMANDS.includes(command as NowPlayingCommand)) {
    throw new ValidationError(`command must be one of: ${NOW_PLAYING_COMMANDS.join(", ")}`);
  }
  return command as NowPlayingCommand;
}
