// The new arrivals feed (visual direction 7.4): launches, promotions, demotions and new planets, newest first.
// Each row opens its reason; the coin opens its card and the ticker its planet.
import { explainEvent, type ArrivalEvent, type GlossaryEntry, type Rule, type RuleId } from '@solarsystem/shared';
import { memo, useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import type { CompanyView } from '../data/merge.js';
import { useData } from '../data/store.js';
import { HowLink, ruleSection } from '../how/HowLink.js';
import { age, coinLabel, when } from '../format.js';
import { useReplaying } from '../replay/store.js';
import { SCENE } from '../scene/legend.js';
import { useMediaQuery, WIDE } from '../state/media.js';
import { useChooseRow } from '../shell/Drawer.js';
import { useNow } from '../state/now.js';
import { planetLabel } from '../table/columns.js';
import { useDisclosure } from './disclosure.js';
import { SOURCE, sourceLine } from './Figure.js';
import { LaunchpadName } from './LaunchpadName.js';
import { disclosureButton, Popover } from './Popover.js';
import './cards.css';

const eventKey = (e: ArrivalEvent): string => `${e.at}|${e.kind}|${e.mint}|${e.companyId}`;

/** The keys new since the previous list; nothing on the first list seen once the data has loaded. */
function useNewKeys(keys: string[], loaded: boolean): Set<string> {
  const previous = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!loaded) return;
    const now = new Set(keys);
    const before = previous.current;
    previous.current = now;
    setFresh(before === null ? new Set() : new Set(keys.filter((k) => !before.has(k))));
  }, [keys, loaded]);
  return fresh;
}

/** What a feed row says the event was, with the coin and the planet as buttons. */
function headline(e: ArrivalEvent, coin: ReactNode, planet: ReactNode): ReactNode {
  switch (e.kind) {
    case 'launch':
      return (
        <>
          {coin}
          <span className="feed-arrow" aria-hidden="true">
            {' \u2192 '}
          </span>
          <span className="visually-hidden"> launched on </span>
          {planet}
        </>
      );
    case 'star_to_planet':
      return <>{planet} became a planet</>;
    case 'promoted':
      return (
        <>
          {coin} became a moon of {planet}
        </>
      );
    case 'demoted':
      return (
        <>
          {coin} is no longer a moon of {planet}
        </>
      );
    default:
      return (
        <>
          {coin}, {planet}
        </>
      );
  }
}

/** What the Why button asks about, for a screen reader: each row's button has its own name. */
function whyAbout(e: ArrivalEvent, planet: string): string {
  const coin = coinLabel(e);
  switch (e.kind) {
    case 'launch':
      return `${coin} launched`;
    case 'star_to_planet':
      return `${planet} became a planet`;
    case 'promoted':
      return `${coin} became a moon`;
    case 'demoted':
      return `${coin} is no longer a moon`;
    default:
      return coin;
  }
}

/**
 * Where How it works explains an event that names no rule: a launch at the launchpads (the legend's 'factories'), a
 * new planet at what a planet is. A body section is typed by the glossary's ids; the sky's legend ids are plain strings, so that one is not.
 */
const HOW_SECTION: ReadonlyMap<string, `body-${GlossaryEntry['id']}` | 'sky-factories'> = new Map<string, `body-${GlossaryEntry['id']}` | 'sky-factories'>([
  ['launch', 'sky-factories'],
  ['star_to_planet', 'body-planet'],
]);

const FeedRow = memo(function FeedRow(p: { e: ArrivalEvent; planet: string; isNew: boolean; rules: Record<RuleId, Rule>; inForce: ReadonlySet<RuleId>; now: number }) {
  const choose = useChooseRow();
  const id = useId();
  const d = useDisclosure(id);
  const { e } = p;
  const why = explainEvent(e, p.rules, { origin: e.originDex, inForce: p.inForce });
  // The age, with the full moment in UTC as its title.
  const ago = <span title={when(e.at)}>{`${age(e.at, p.now)} ago`}</span>;
  const second =
    e.kind === 'launch' ? (
      <>
        {e.originDex === null ? 'origin not available' : <LaunchpadName dex={e.originDex} />}
        {', '}
        {ago}
      </>
    ) : (
      ago
    );
  const rule = why.ruleIds[0];
  const section = rule !== undefined ? ruleSection(rule) : HOW_SECTION.get(e.kind);
  const onWhy = (ev: MouseEvent): void => {
    ev.stopPropagation();
    d.toggle();
  };
  const coin = (
    <button type="button" className="text-button feed-coin" onClick={() => choose({ company: e.companyId, coin: e.mint })}>
      {coinLabel(e)}
    </button>
  );
  const planet = (
    <button type="button" className="text-button feed-planet" onClick={() => choose({ company: e.companyId, coin: null })}>
      {p.planet}
    </button>
  );
  return (
    <li className={p.isNew ? 'feed-row feed-new' : 'feed-row'}>
      <span className="feed-line">{headline(e, coin, planet)}</span>
      <span className="feed-second">
        <i>{second}</i>
        <button {...disclosureButton(id, d)} className="text-button feed-why" onClick={onWhy}>
          Why<span className="visually-hidden">: {whyAbout(e, p.planet)}</span>
        </button>
      </span>
      <Popover id={id} open={d.open} hide={d.hide}>
        <span className="popover-text">{why.text}</span>
        {section !== undefined && (
          <HowLink className="popover-link" to={section}>
            How this works
          </HowLink>
        )}
      </Popover>
    </li>
  );
});

/**
 * The feed; `inert` while a panel covers it (narrow screens). On the tables page (`fold` 'tables') it folds into a
 * disclosure under 1,200 px. Over the sky (`fold` 'sky') it is a box at the top left whose title row has a button that
 * folds the list away and opens it again (call 11); it starts folded in a window under SCENE.feedFoldBelowPx tall.
 */
export function ArrivalsFeed({ inert = false, fold = 'tables' }: { inert?: boolean; fold?: 'tables' | 'sky' }) {
  const { arrivals, companies, meta, rules, rulesInForce, publishedAt } = useData();
  const now = useNow();
  const wide = useMediaQuery(WIDE, true);
  // Over the sky only, and not kept: each visit starts from the window's height.
  const [open, setOpen] = useState(() => window.innerHeight >= SCENE.feedFoldBelowPx);
  const listId = useId();
  // While a replay is on screen the feed, which shows today's arrivals, dims (visual direction 7.4); it stays usable.
  const replaying = useReplaying();
  const headingId = useId();
  const events = useMemo(() => {
    const seen = new Set<string>();
    return [...arrivals]
      .sort((a, b) => b.at - a.at)
      .filter((e) => {
        const k = eventKey(e);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }, [arrivals]);
  const keys = useMemo(() => events.map(eventKey), [events]);
  const fresh = useNewKeys(keys, meta !== null);
  const byId = useMemo(() => new Map<string, CompanyView>(companies.map((c) => [c.id, c])), [companies]);

  const list =
    meta === null ? (
      <p className="panel-note">Loading the latest data.</p>
    ) : events.length === 0 ? (
      <p className="panel-note">No arrivals recorded yet.</p>
    ) : (
      <>
        <ol id={listId} className="feed-list">
          {events.map((e, i) => {
            const c = byId.get(e.companyId);
            return <FeedRow key={keys[i]} e={e} planet={c === undefined ? e.companyId : planetLabel(c)} isNew={fresh.has(keys[i]!)} rules={rules} inForce={rulesInForce} now={now} />;
          })}
        </ol>
        <p className="panel-note feed-source">{sourceLine(SOURCE.recorded, publishedAt.arrivals, now)}</p>
      </>
    );

  const title = (
    <>
      <span className="feed-dot" aria-hidden="true" />
      New arrivals
    </>
  );
  if (fold === 'sky') {
    return (
      <section className={`feed feed-sky${open ? '' : ' feed-folded'}${replaying ? ' feed-replaying' : ''}`} aria-labelledby={headingId} inert={inert}>
        <div className="feed-head">
          <h2 id={headingId} className="feed-title">
            {title}
          </h2>
          {/* It names the list only while the list is in the tree: folded, or before any arrival, there is none. */}
          <button
            type="button"
            className="text-button feed-fold"
            aria-expanded={open}
            aria-controls={open && meta !== null && events.length > 0 ? listId : undefined}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? 'Hide ' : 'Show '}
            <span className="visually-hidden">new arrivals</span>
          </button>
        </div>
        {open && list}
      </section>
    );
  }
  if (wide) {
    return (
      <section className={`feed${replaying ? ' feed-replaying' : ''}`} aria-labelledby={headingId} inert={inert}>
        <h2 id={headingId} className="feed-title">
          {title}
        </h2>
        {list}
      </section>
    );
  }
  return (
    <details className={`feed feed-collapsed${replaying ? ' feed-replaying' : ''}`} inert={inert}>
      <summary className="feed-title">{title}</summary>
      {list}
    </details>
  );
}
