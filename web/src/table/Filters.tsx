import { useState } from 'react';
import type { Tier } from '@solarsystem/shared';
import { useView } from '../state/useView.js';
import { DEFAULT_VIEW, parseView, toSearch, type View } from '../state/url.js';
import { DEFAULT_TIERS } from './columns.js';

/** A patch as the URL keeps it: written and read back, so cleaned the same way `set` cleans it. */
const kept = (patch: Partial<View>): View => parseView(toSearch({ ...DEFAULT_VIEW, ...patch }));

/**
 * What an input shows: the text as typed, not the view's cleaned value, so spaces and a half-typed
 * number survive. It is replaced from the view only when the view changes to something the draft
 * does not clean to (Back, a tab change).
 */
function useDraft(value: string, clean: (draft: string) => string): [string, (d: string) => void] {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== clean(draft)) setDraft(value);
  }
  return [draft, setDraft];
}

/** The text filter above every table. */
export function TextFilter() {
  const { view, set } = useView();
  const [draft, setDraft] = useDraft(view.q, (d) => kept({ q: d }).q);
  return (
    <label className="filter filter-text">
      <span className="filter-label">Filter</span>
      <input
        type="search"
        value={draft}
        placeholder="name, ticker or address"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setDraft(e.target.value);
          set({ q: e.target.value }, { push: false });
        }}
      />
    </label>
  );
}

type NumberField = 'ageMinDays' | 'ageMaxDays' | 'minLiquidityUsd';

const asText = (n: number | null): string => (n === null ? '' : String(n));
/** A typed number as the URL would keep it; null for nothing or anything it would refuse. */
const toNumber = (field: NumberField, d: string): number | null => (d.trim() === '' ? null : kept({ [field]: Number(d) })[field]);

function NumberInput(p: { label: string; draft: string; onDraft: (d: string) => void; invalid?: boolean; describedBy?: string }) {
  return (
    <label className="filter filter-number">
      <span className="filter-label">{p.label}</span>
      <input
        type="number"
        min={0}
        step="any"
        inputMode="decimal"
        value={p.draft}
        aria-invalid={p.invalid === true ? true : undefined}
        aria-describedby={p.invalid === true ? p.describedBy : undefined}
        onChange={(e) => p.onDraft(e.target.value)}
      />
    </label>
  );
}

function LiquidityFilter() {
  const { view, set } = useView();
  const [draft, setDraft] = useDraft(asText(view.minLiquidityUsd), (d) => asText(toNumber('minLiquidityUsd', d)));
  return (
    <NumberInput
      label="Minimum liquidity (USD)"
      draft={draft}
      onDraft={(d) => {
        setDraft(d);
        set({ minLiquidityUsd: toNumber('minLiquidityUsd', d) }, { push: false });
      }}
    />
  );
}

/** The age range as typed: both ends, and whether they contradict each other (minimum above maximum). */
function ageRange(minText: string, maxText: string): { lo: number | null; hi: number | null; invalid: boolean } {
  const lo = toNumber('ageMinDays', minText);
  const hi = toNumber('ageMaxDays', maxText);
  const invalid = lo !== null && hi !== null && lo > hi;
  // A contradictory range filters nothing: the view holds no age bound while the inputs say why.
  return invalid ? { lo: null, hi: null, invalid } : { lo, hi, invalid };
}

// Both drafts are one string, so each is checked against the other: a number input never holds '|'.
const pairText = (lo: string, hi: string): string => `${lo}|${hi}`;
const splitPair = (d: string): [string, string] => {
  const i = d.indexOf('|');
  return [d.slice(0, i), d.slice(i + 1)];
};

/** Both ends of the age range are written together; while the minimum is above the maximum, neither is. */
function AgeFilter() {
  const { view, set } = useView();
  const [draft, setDraft] = useDraft(pairText(asText(view.ageMinDays), asText(view.ageMaxDays)), (d) => {
    const r = ageRange(...splitPair(d));
    return pairText(asText(r.lo), asText(r.hi));
  });
  const [min, max] = splitPair(draft);
  const { invalid } = ageRange(min, max);
  const write = (minText: string, maxText: string): void => {
    setDraft(pairText(minText, maxText));
    const r = ageRange(minText, maxText);
    set({ ageMinDays: r.lo, ageMaxDays: r.hi }, { push: false });
  };
  return (
    <>
      <NumberInput label="Minimum age (days)" draft={min} onDraft={(d) => write(d, max)} invalid={invalid} describedBy="age-range-note" />
      <NumberInput label="Maximum age (days)" draft={max} onDraft={(d) => write(min, d)} invalid={invalid} describedBy="age-range-note" />
      {invalid && (
        <span className="filter-note" id="age-range-note">
          Minimum is above maximum.
        </span>
      )}
    </>
  );
}

const TIER_CHOICES = ['asteroid', 'dust', 'faded'] as const satisfies readonly Tier[];
const sameTiers = (a: readonly Tier[], b: readonly Tier[]): boolean => a.length === b.length && a.every((t) => b.includes(t));

/** The Asteroids tab's filters: planet, tier, origin, age range and minimum liquidity. */
export function AsteroidFilters({ planets, origins }: { planets: Array<{ id: string; label: string }>; origins: string[] }) {
  const { view, set } = useView();
  const tiers: Tier[] = (view.tiers ?? DEFAULT_TIERS).filter((t) => t !== 'moon');
  const toggle = (t: Tier): void => {
    const next = tiers.includes(t) ? tiers.filter((x) => x !== t) : [...tiers, t];
    // The default is left out of the URL; an empty choice cannot be written, so it is the default too.
    set({ tiers: next.length === 0 || sameTiers(next, DEFAULT_TIERS) ? null : next }, { push: false });
  };
  const planetKnown = view.planet === null || planets.some((p) => p.id === view.planet);
  const originKnown = view.origin === null || origins.includes(view.origin);
  return (
    <div className="filters" role="group" aria-label="Asteroid filters">
      <label className="filter">
        <span className="filter-label">Planet</span>
        <select value={view.planet ?? ''} onChange={(e) => set({ planet: e.target.value === '' ? null : e.target.value }, { push: false })}>
          <option value="">All planets</option>
          {!planetKnown && <option value={view.planet!}>{view.planet}</option>}
          {planets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="filter filter-tiers">
        <legend className="filter-label">Tier</legend>
        {TIER_CHOICES.map((t) => (
          <label key={t} className="tier-choice">
            <input type="checkbox" checked={tiers.includes(t)} onChange={() => toggle(t)} />
            {t}
          </label>
        ))}
      </fieldset>
      <label className="filter">
        <span className="filter-label">Origin</span>
        <select value={view.origin ?? ''} onChange={(e) => set({ origin: e.target.value === '' ? null : e.target.value }, { push: false })}>
          <option value="">All origins</option>
          {!originKnown && <option value={view.origin!}>{view.origin}</option>}
          {origins.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </label>
      <AgeFilter />
      <LiquidityFilter />
    </div>
  );
}
