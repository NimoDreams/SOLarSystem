import type { Scheduler } from './scheduler.js';

/** Ticks until the time is up or the signal aborts. An ended scheduler idles: no jobs, no client calls. */
export async function runLoop(o: {
  scheduler: Scheduler;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  minutes?: number;
  signal: AbortSignal;
  tickEverySec?: number;
}): Promise<void> {
  const deadline = o.minutes === undefined ? Infinity : o.now() + o.minutes * 60;
  const pauseMs = (o.tickEverySec ?? 5) * 1000;
  while (!o.signal.aborted && o.now() < deadline) {
    await o.scheduler.tick();
    if (o.signal.aborted || o.now() >= deadline) break;
    await o.sleep(pauseMs);
  }
}
