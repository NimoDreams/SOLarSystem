// The reader of arrivals.json.
import { ARRIVAL_KINDS, isSolanaAddress, type ArrivalEvent, type ArrivalsFile } from '@solarsystem/shared';
import { companyId, each, file, list, num, obj, text } from './validate-common.js';

function detailRecord(x: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(x) ?? {})) {
    const n = num(v);
    // A threshold is a dollar bar: whole dollars, cut down, as the rule values are.
    if (n !== null && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k)) out[k] = k === 'threshold' ? Math.trunc(n) : n;
  }
  return out;
}

function arrivalEvent(x: unknown): ArrivalEvent | null {
  const o = obj(x);
  if (o === null || !isSolanaAddress(o['mint'])) return null;
  const at = num(o['at']);
  // Only the kinds the feed shows; any other is dropped.
  const kind = (ARRIVAL_KINDS as readonly unknown[]).includes(o['kind']) ? (o['kind'] as string) : null;
  const id = companyId(o['companyId']);
  if (at === null || kind === null || id === null) return null;
  return {
    at,
    kind,
    mint: o['mint'],
    companyId: id,
    symbol: text(o['symbol']),
    name: text(o['name']),
    originDex: text(o['originDex']),
    ruleId: text(o['ruleId']),
    detail: detailRecord(o['detail']),
  };
}

export function readArrivals(json: unknown): ArrivalsFile | null {
  const events = list(file(json)?.['events']);
  return events === null ? null : { version: 1, events: each(events, arrivalEvent) };
}
