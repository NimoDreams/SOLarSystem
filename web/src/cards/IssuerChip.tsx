// Issuer chips (visual direction 7.2): a hollow ring in the issuer's colour (3.2), then the name in italic.
import { ISSUER_SITES, lookup, type Issuer } from '@solarsystem/shared';
import { useData } from '../data/store.js';
import { NA } from '../format.js';
import { issuerColour, orderIssuers, otherIssuerOrder } from '../table/issuers.js';
import { AddressLine, ExternalLink } from './Links.js';
import './cards.css';

interface IssuerLike {
  id: string;
  name: string | null;
}

// The colour order of further issuers depends on every company; it is worked out once per data set.
const orders = new WeakMap<object, Map<string, number>>();
function orderFor(companies: ReadonlyArray<{ issuers: IssuerLike[] }>): Map<string, number> {
  let o = orders.get(companies);
  if (o === undefined) {
    o = otherIssuerOrder(companies);
    orders.set(companies, o);
  }
  return o;
}

/** What an issuer is called on the page. */
export const issuerName = (i: IssuerLike): string => i.name ?? (i.id === 'unknown' ? 'unknown issuer' : i.id);

/** A company's issuers in the fixed issuer order, each with the class of its colour. */
function useOrderedIssuers<T extends IssuerLike>(issuers: T[]): Array<{ issuer: T; colourClass: string }> {
  const { companies } = useData();
  const others = orderFor(companies);
  return orderIssuers(issuers, others).map((issuer) => ({ issuer, colourClass: `chip-${issuerColour(issuer, others.get(issuer.id) ?? -1).slice(2)}` }));
}

export function IssuerChip(p: { issuer: IssuerLike; colourClass: string }) {
  return (
    <span className={`chip ${p.colourClass}`}>
      <span className="chip-ring" aria-hidden="true" />
      {issuerName(p.issuer)}
    </span>
  );
}

/** One chip per issuer, in the fixed issuer order. */
export function IssuerChips({ issuers }: { issuers: IssuerLike[] }) {
  const ordered = useOrderedIssuers(issuers);
  return (
    <span className="chips">
      {ordered.map(({ issuer, colourClass }) => (
        <IssuerChip key={issuer.id} issuer={issuer} colourClass={colourClass} />
      ))}
    </span>
  );
}

/** Each issuer's chip, then its site if the hand-kept list has one, then its Solana tokens: symbol, shortened mint, copy button and explorer link. */
export function IssuerTokens({ issuers, sites = ISSUER_SITES }: { issuers: Issuer[]; sites?: Readonly<Record<string, string>> }) {
  const ordered = useOrderedIssuers(issuers);
  if (ordered.length === 0) return <p className="panel-note">Issuers: {NA}.</p>;
  return (
    <ul className="issuer-list">
      {ordered.map(({ issuer, colourClass }) => (
        <li key={issuer.id} className="issuer">
          <IssuerChip issuer={issuer} colourClass={colourClass} />
          <ExternalLink href={lookup(sites, issuer.id)}>Site</ExternalLink>
          <ul className="token-list">
            {issuer.tokens.map((t) => (
              <li key={t.mint} className="token">
                <span className="token-symbol">{t.symbol ?? 'symbol not available'}</span>
                <AddressLine address={t.mint} />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
