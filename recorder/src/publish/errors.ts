/**
 * How a caught error is described in a log line. The AWS SDK puts account ids, role ARNs, instance ids
 * and bucket names into its messages, and Node's file system errors put absolute paths into theirs, so
 * for those only the error's name, its code and the HTTP status are logged. Any other error keeps its
 * message: those are written by this code and hold nothing about the deployment. So does a SqliteError,
 * which is the only way to learn which query failed: its message names a table or a column, never a path.
 */
export function describeError(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  if (e.name === 'SqliteError') {
    const code = (e as Error & { code?: unknown }).code;
    return typeof code === 'string' ? `${e.name} ${code}: ${e.message}` : `${e.name}: ${e.message}`;
  }
  const bag = e as Error & { $metadata?: { httpStatusCode?: unknown }; code?: unknown };
  const status = bag.$metadata?.httpStatusCode;
  const hasStatus = typeof status === 'number';
  const code = typeof bag.code === 'string' ? bag.code : null;
  if (!hasStatus && bag.$metadata === undefined && code === null) return e.message;
  const label = code !== null && code !== e.name ? `${e.name} ${code}` : e.name;
  return hasStatus ? `${label} (${status})` : label;
}

/** Counts consecutive failures; a success resets the count. `failed()` is true once the limit is reached. */
export function failureStreak(limit: number): { ok(): void; fail(): boolean } {
  let n = 0;
  return {
    ok: () => {
      n = 0;
    },
    fail: () => ++n >= limit,
  };
}
