// The How it works page: every rule, threshold, source and limit that shapes what the app shows, printed from the
// values the recorder ran with (meta.rules through buildRules) and from SCHEDULE. No figure is typed here.
// Only the rules meta carries are in force: a rule it does not carry has no section and is stated nowhere, and
// until meta has loaded no rule is printed at all.
// A full-screen dialog over the app, opened by ?how= (a section id after the = scrolls to it).
import {
  detailsCadence,
  GLOSSARY,
  LIMITS,
  RULE_VALUES,
  ROLLING_WINDOW,
  SCHEDULE,
  SOURCES,
  span,
  usd,
  type MetaFile,
  type Rule,
  type RuleId,
} from '@solarsystem/shared';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { closeOpenDisclosure } from '../cards/disclosure.js';
import { useData } from '../data/store.js';
import { count, NA, when } from '../format.js';
import { LEGEND, SCENE } from '../scene/legend.js';
import { FEATURES, type Features } from '../state/scene.js';
import { useView } from '../state/useView.js';
import { HowLink, ruleSection } from './HowLink.js';
import { howOften, shownNow } from './howOften.js';
import './how.css';

type Rules = Record<RuleId, Rule>;
type InForce = ReadonlySet<RuleId>;

/** Every rule, in the order shared lists them. */
const RULE_IDS = Object.keys(RULE_VALUES) as RuleId[];

/** A short name for each rule, for its heading and the links to it. */
const RULE_TITLES: Readonly<Record<RuleId, string>> = {
  moonLiquidityUsd: 'The moon bar',
  moonVolumeUsd: 'The moon volume bar',
  moonSilentDays: 'The silence limit',
  moonDemoteLiquidityUsd: 'The demotion bar',
  moonDemoteChecks: 'Demotion readings',
  moonDemoteMinGapSec: 'The demotion wait',
  activeVolumeUsd: 'The active bar',
  fadeAfterDays: 'Fading',
  heatLaunchUsd: 'Launches in activity',
  heatCushionUsd: 'The heat cushion',
  heatRatioCap: 'The heat cap',
  surgeRatio: 'The surge ratio',
  surgeActivityUsd: 'The surge floor',
  normDays: 'Usual activity',
};

/** A rule's current value in words, by its unit. */
function valueOf(r: Rule): string {
  switch (r.unit) {
    case 'usd':
      return usd(r.value);
    case 'days':
      return `${count(r.value)} days`;
    case 'checks':
      return `${count(r.value)} readings`;
    case 'ratio':
      return `${count(r.value)} times`;
    case 'seconds':
      return span(r.value);
    default:
      return count(r.value);
  }
}

const STATE: Readonly<Record<MetaFile['state'], string>> = {
  live: 'Live',
  paused: 'Paused: the recorder is not reading new data for now',
  ended: 'Ended: the recorder has stopped',
};

const plural = (n: number, one: string, many: string): string => `${count(n)} ${n === 1 ? one : many}`;

type Go = (id: string) => void;

/** A link to a section of this page: in the app it moves there without loading a page; opened apart, it is a URL. */
function SectionLink({ id, go, children }: { id: string; go: Go; children: ReactNode }) {
  return (
    <HowLink className="how-link" to={id} go={go}>
      {children}
    </HowLink>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="how-section" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="how-h2" tabIndex={-1}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Links to the sections of the rules named that are in force. */
function RuleLinks({ ids: named, inForce, go }: { ids: readonly RuleId[]; inForce: InForce; go: Go }) {
  const ids = named.filter((id) => inForce.has(id));
  if (ids.length === 0) return null;
  return (
    <p className="how-rule-links">
      <span className="how-label">Rules</span>
      {ids.map((id) => (
        <SectionLink key={id} id={ruleSection(id)} go={go}>
          {RULE_TITLES[id]}
        </SectionLink>
      ))}
    </p>
  );
}

function Bodies({ rules, inForce, go, features }: { rules: Rules; inForce: InForce; go: Go; features: Features }) {
  return (
    <Section id="bodies" title="What each body is">
      {shownNow(GLOSSARY, features).map((g) => (
        <div key={g.id} id={`body-${g.id}`} className="how-entry">
          <h3 className="how-h3">{g.title}</h3>
          <p>{g.text(rules, inForce)}</p>
          <RuleLinks ids={g.ruleIds} inForce={inForce} go={go} />
        </div>
      ))}
    </Section>
  );
}

function RuleSection({ rule }: { rule: Rule }) {
  return (
    <Section id={ruleSection(rule.id)} title={RULE_TITLES[rule.id]}>
      <p>{rule.statement}</p>
      <p>
        <em>Why:</em> {rule.reason}
      </p>
      <p className="how-value">
        <span className="how-label">Value now</span> {valueOf(rule)}
      </p>
    </Section>
  );
}

function Heat({ rules, inForce, go }: { rules: Rules; inForce: InForce; go: Go }) {
  const r = rules;
  return (
    <Section id="heat" title="How heat is worked out">
      <h3 className="how-h3">Activity</h3>
      <p>
        {`A planet's activity is its memecoins' volume over ${ROLLING_WINDOW}, plus a fixed amount for each launch. `}
        {r.heatLaunchUsd.statement}
      </p>
      <h3 className="how-h3">Usual activity</h3>
      <p>
        {r.normDays.statement} A planet with no days recorded yet has no usual level: it is compared with itself, so
        its ratio is one.
      </p>
      <h3 className="how-h3">The ratio</h3>
      <p>
        {`The ratio is a planet's activity over its usual activity. ${r.heatCushionUsd.statement} ${r.heatRatioCap.statement}`}
      </p>
      <h3 className="how-h3">Rank</h3>
      <p>
        A planet's heat is its ratio multiplied by the logarithm of its activity, so of two planets equally far above
        their usual level, the busier one is hotter. Planets are ranked by heat, hottest first; equal heat goes by the
        company's id.
      </p>
      <h3 className="how-h3">Surging</h3>
      <p>{`${r.surgeRatio.statement} ${r.surgeActivityUsd.statement}`}</p>
      <RuleLinks ids={['heatLaunchUsd', 'normDays', 'heatCushionUsd', 'heatRatioCap', 'surgeRatio', 'surgeActivityUsd']} inForce={inForce} go={go} />
    </Section>
  );
}

/** What each mark of the sky means, printed from LEGEND with the values the scene and the recorder run with. */
function Sky({ rules, features }: { rules: Rules; features: Features }) {
  return (
    <Section id="sky" title="Reading the sky">
      {LEGEND.filter((e) => e.shownIn === undefined || features[e.shownIn]).map((e) => (
        <div key={e.id} id={`sky-${e.id}`} className="how-entry">
          <h3 className="how-h3">{e.title}</h3>
          <p>{e.text(SCENE, rules)}</p>
        </div>
      ))}
    </Section>
  );
}

/** Whether an entry's rule, if it names one, is in force: a source or limit that ships with a rule is shown only with it. */
const holds = (e: { requires?: RuleId }, inForce: InForce): boolean => e.requires === undefined || inForce.has(e.requires);

function Sources({ inForce }: { inForce: InForce }) {
  return (
    <Section id="sources" title="Where the data comes from">
      <p>Every figure comes from the CoinGecko API, read by the recorder and published for this page.</p>
      <div className="how-table-wrap">
        <table className="how-table">
          <thead>
            <tr>
              <th scope="col">What it supplies</th>
              <th scope="col">CoinGecko endpoint</th>
              <th scope="col">How often</th>
            </tr>
          </thead>
          <tbody>
            {SOURCES.filter((s) => holds(s, inForce)).map((s) => (
              <tr key={s.id}>
                <td>{s.supplies}</td>
                <td className="how-endpoint">{s.endpoint}</td>
                <td>{howOften(s.every)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div id="sources-cap" className="how-entry">
        <h3 className="how-h3">Market cap and FDV</h3>
        <p>
          A memecoin's card and the moons and asteroids tables show one of two sizes. Market cap is CoinGecko's figure for the
          token; FDV is the fully diluted value, the price in its deepest pool times its total supply. Both come from the
          token's deepest pool as CoinGecko reports it, and are as old as that pool's last reading.
        </p>
        <p>
          The figure shown is the market cap where CoinGecko has one for the memecoin, which it gives only where it has a
          verified circulating supply. Otherwise it is the FDV, marked as FDV, and where CoinGecko has neither the figure is
          marked as not available. A thin pool can make an FDV large. Neither figure shapes the sky.
        </p>
      </div>
    </Section>
  );
}

function Details({ meta }: { meta: MetaFile | null }) {
  const tiers = meta?.counts.memecoins;
  const c = detailsCadence({ moon: tiers?.moon ?? 0, asteroid: tiers?.asteroid ?? 0 });
  let round: string;
  if (tiers === undefined) {
    round = `How long a full round of the asteroids takes at today's count is ${NA} until the data loads.`;
  } else if (tiers.asteroid === 0) {
    round = 'There are no asteroids at today’s count.';
  } else if (c.asteroidDaysAtBest === null) {
    round = `At today's count of ${plural(tiers.moon, 'moon', 'moons')}, the moons take every read, so the asteroids wait until the moons are up to date.`;
  } else {
    const days = Math.ceil(c.asteroidDaysAtBest);
    round =
      `At today's count of ${plural(tiers.moon, 'moon', 'moons')} and ${plural(tiers.asteroid, 'asteroid', 'asteroids')}, ` +
      `a full round of the asteroids takes at least about ${plural(days, 'day', 'days')}, and longer while many new tokens launch.`;
  }
  return (
    <Section id="details" title="Token details">
      <p>
        A memecoin's details are its holder count, the share held by its largest holders, whether mint and freeze
        authority are still set, and how much of its pool's liquidity is locked. They are read a few tokens at a time.
      </p>
      <p>{`Moons go first: each moon is re-read about every ${span(c.moonEverySec)}.`}</p>
      <p>{`An asteroid is read again no sooner than ${span(SCHEDULE.asteroidDetailsSec)} after its last read.`}</p>
      <p>
        Asteroids are read in turn: newly seen ones first, the most traded of them first, then the ones read longest
        ago. {round}
      </p>
      <p>Dust and faded tokens are never read. Every token's details say how old they are.</p>
    </Section>
  );
}

function Limits({ rules, inForce, features }: { rules: Rules; inForce: InForce; features: Features }) {
  return (
    <Section id="limits" title="Known limits">
      <ul className="how-list">
        {shownNow(LIMITS, features)
          .filter((l) => holds(l, inForce))
          .map((l) => (
          <li key={l.id}>{l.text(rules)}</li>
        ))}
        <li>
          Search finds companies at once; memecoins are searchable once their list has loaded, which starts when the
          search box is first used.
        </li>
      </ul>
    </Section>
  );
}

function Not() {
  return (
    <Section id="not" title="What the app does not do">
      <ul className="how-list">
        <li>No trading: it shows data and cannot buy, sell or swap anything.</li>
        <li>No wallet connection: it never asks for a wallet or connects to one.</li>
        <li>No financial advice: nothing here recommends buying, selling or holding any token or stock.</li>
        <li>
          No affiliation: SOLarSystem is not affiliated with CoinGecko, Superteam, Solana, or any issuer or launchpad.
          CoinGecko is credited as the source of the data.
        </li>
      </ul>
    </Section>
  );
}

function Live({ meta }: { meta: MetaFile | null }) {
  const n = (v: number | undefined): string => count(v ?? null);
  const figures: Array<[string, string]> = [
    ['Recording started', when(meta?.recordingStartedAt ?? null)],
    ['Last update', when(meta?.lastRecordedAt ?? null)],
    ['State', meta === null ? NA : STATE[meta.state] ?? NA],
    ['Planets', n(meta?.counts.planets)],
    ['Stars', n(meta?.counts.stars)],
    ['Moons', n(meta?.counts.memecoins.moon)],
    ['Asteroids', n(meta?.counts.memecoins.asteroid)],
    ['Dust', n(meta?.counts.memecoins.dust)],
    ['Faded', n(meta?.counts.memecoins.faded)],
  ];
  return (
    <Section id="live" title="Live figures">
      <dl className="how-figures">
        {figures.map(([label, value]) => (
          <div key={label} className="how-figure">
            <dt className="how-label">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

/** The contents: each section, the rules nested under one entry. Before meta has loaded, only what is shown. */
function Contents({ go, ruleIds, loaded, sky }: { go: Go; ruleIds: readonly RuleId[]; loaded: boolean; sky: boolean }) {
  const item = (id: string, title: string): ReactNode => (
    <li key={id}>
      <SectionLink id={id} go={go}>
        {title}
      </SectionLink>
    </li>
  );
  return (
    <nav className="how-toc" aria-label="Contents">
      <ul>
        {loaded && item('bodies', 'What each body is')}
        {ruleIds.length > 0 && (
          <li>
            <span className="how-toc-group">The rules</span>
            <ul>{ruleIds.map((id) => item(ruleSection(id), RULE_TITLES[id]))}</ul>
          </li>
        )}
        {loaded && item('heat', 'How heat is worked out')}
        {loaded && sky && item('sky', 'Reading the sky')}
        {item('sources', 'Where the data comes from')}
        {item('details', 'Token details')}
        {loaded && item('limits', 'Known limits')}
        {item('not', 'What the app does not do')}
        {item('live', 'Live figures')}
      </ul>
    </nav>
  );
}

/** The page while view.how is set; nothing otherwise. `features` says what of the sky to explain (this build's by default). */
export function HowItWorks({ features = FEATURES }: { features?: Features }) {
  const { view } = useView();
  if (view.how === null) return null;
  return <HowPage section={view.how} features={features} />;
}

function HowPage({ section, features }: { section: string; features: Features }) {
  const { set } = useView();
  const { meta, rules, rulesInForce } = useData();
  // The rules are printed from the values the recorder runs, so not before meta has said what they are.
  const loaded = meta !== null;
  const ruleIds = loaded ? RULE_IDS.filter((id) => rulesInForce.has(id)) : [];
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  // Read while rendering the first time, before the app behind turns inert: the element that opened the page.
  const [opener] = useState(() => document.activeElement);
  const [visit, setVisit] = useState(0);

  // The page covers every popover's button, so an open popover closes, however the page was opened.
  useEffect(() => {
    closeOpenDisclosure();
  }, []);

  // Opening, or moving to a section: scroll it into view and focus its heading; an unknown id opens at the top.
  // Again once meta has loaded, when the rule sections first appear.
  useEffect(() => {
    const page = root.current;
    if (page === null) return;
    const target = [...page.querySelectorAll('section[id]')].find((s) => s.id === section);
    const heading = target?.querySelector('h2');
    if (target !== undefined && heading instanceof HTMLElement) {
      // The section scrolls, so its scroll margin keeps the heading clear of the sticky title.
      target.scrollIntoView?.({ block: 'start' });
      heading.focus({ preventScroll: true });
    } else {
      page.scrollTop = 0;
      page.querySelector<HTMLElement>('.how-title')?.focus({ preventScroll: true });
    }
  }, [section, visit, loaded]);

  // Closing gives the focus back to the element that opened the page, if it is still there.
  useEffect(
    () => () => {
      if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) opener.focus();
    },
    [opener],
  );

  const go: Go = (id) => {
    if (id === section) setVisit((v) => v + 1);
    else set({ how: id });
  };

  return (
    <div ref={root} className="how" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="how-sheet">
        <header className="how-head">
          <h1 id={titleId} className="how-title" tabIndex={-1}>
            How it works
          </h1>
          <button type="button" className="text-button how-close" onClick={() => set({ how: null })}>
            Close
          </button>
        </header>
        <p className="how-intro">
          This page sets out every rule, threshold, source and limit behind what SOLarSystem shows. Each figure on it
          is printed from the values the recorder runs with, so it changes when they do.
        </p>
        <p className="how-attribution">Data by CoinGecko API</p>
        <Contents go={go} ruleIds={ruleIds} loaded={loaded} sky={features.sky} />
        {!loaded && <p className="how-intro">The rules, and what each body is, are printed here once the data has loaded.</p>}
        {loaded && <Bodies rules={rules} inForce={rulesInForce} go={go} features={features} />}
        {ruleIds.map((id) => (
          <RuleSection key={id} rule={rules[id]} />
        ))}
        {loaded && <Heat rules={rules} inForce={rulesInForce} go={go} />}
        {loaded && features.sky && <Sky rules={rules} features={features} />}
        <Sources inForce={rulesInForce} />
        <Details meta={meta} />
        {loaded && <Limits rules={rules} inForce={rulesInForce} features={features} />}
        <Not />
        <Live meta={meta} />
      </div>
    </div>
  );
}
