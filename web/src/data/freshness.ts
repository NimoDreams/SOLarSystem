// The freshness label beside the wordmark (design sections 6 and 8.1).
import type { MetaFile } from '@solarsystem/shared';

/** Data older than this is no longer called live: design section 6 says "over five minutes old". */
const LIVE_MAX_AGE_SEC = 300;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number): string => String(n).padStart(2, '0');

/** "5 Dec 2026 UTC". */
const day = (t: number): string => {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} UTC`;
};

/** "Data as of 5 Dec 2026, 00:20:00 UTC". */
const exact = (t: number): string => {
  const d = new Date(t * 1000);
  const time = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`;
  return `Data as of ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${time} UTC`;
};

/** `now` is Unix seconds. The label says what state the data is in; `detail` (for the hover) says exactly when it is from. */
export function freshness(
  meta: MetaFile | null,
  now: number,
  o: { sample: boolean; fetchFailing: boolean },
): { label: string; tone: 'live' | 'plain'; detail: string } {
  if (meta === null) return { label: 'Loading', tone: 'plain', detail: 'Waiting for the first data' };
  const detail = exact(meta.generatedAt);
  if (o.sample) return { label: `Sample data from ${day(meta.generatedAt)}`, tone: 'plain', detail };
  if (meta.state === 'ended') return { label: `Recording ended on ${day(meta.recordingEndedAt ?? meta.generatedAt)}`, tone: 'plain', detail };
  if (meta.state === 'paused') return { label: 'Paused', tone: 'plain', detail };
  // A client clock behind the server's gives a negative age: the data is as fresh as it gets.
  const age = Math.max(0, now - meta.generatedAt);
  if (age <= LIVE_MAX_AGE_SEC && !o.fetchFailing) return { label: 'LIVE', tone: 'live', detail };
  // Failing fetches say "delayed" at once, so an age under a minute still reads as one minute.
  const minutes = Math.max(1, Math.floor(age / 60));
  return { label: `Delayed: data is ${minutes} minute${minutes === 1 ? '' : 's'} old`, tone: 'plain', detail };
}
