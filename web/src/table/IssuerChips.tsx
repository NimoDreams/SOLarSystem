import { useData } from '../data/store.js';
import { issuerColour, orderIssuers, otherIssuerOrder } from './issuers.js';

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

/** One chip per issuer, in the fixed issuer order: a ring in the issuer's colour, then the name in italic. */
export function IssuerChips({ issuers }: { issuers: IssuerLike[] }) {
  const { companies } = useData();
  const others = orderFor(companies);
  return (
    <span className="chips">
      {orderIssuers(issuers, others).map((i) => (
        <span key={i.id} className={`chip chip-${issuerColour(i, others.get(i.id) ?? -1).slice(2)}`}>
          <span className="chip-ring" aria-hidden="true" />
          {issuerName(i)}
        </span>
      ))}
    </span>
  );
}
