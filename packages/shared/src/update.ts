/** `GET /api/update`: the running version and the newest release the daily check found. */
export interface UpdateState {
  /** The running version (`0.1.0`), or `dev` for a source run. */
  current: string;
  /** The newest release version (`0.1.1`). Null before the first successful check. */
  latest: string | null;
  /** True when `latest` is newer than `current`. */
  available: boolean;
  /** The release page of `latest`. Null before the first successful check. */
  url: string | null;
  /** ISO-8601 time of the last successful check. Null before the first. */
  checkedAt: string | null;
}
