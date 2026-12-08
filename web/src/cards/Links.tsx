// Outbound links, built only by shared/src/links.ts, and the address copy button.
import { links } from '@solarsystem/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { shortAddress } from '../format.js';
import './cards.css';
import dexScreenerMark from './icons/dexscreener.png';
import geckoTerminalMark from './icons/geckoterminal.svg';
import solscanMark from './icons/solscan.svg';

/** An outbound link that opens in a new tab and sends no referrer; nothing at all for a null address. */
export function ExternalLink(p: { href: string | null; children: ReactNode }) {
  if (p.href === null) return null;
  return (
    <a className="external-link" href={p.href} target="_blank" rel="noopener noreferrer">
      {p.children}
    </a>
  );
}

/**
 * One site's mark as a link of its own, on the shared tile; nothing at all for a null address. The mark is the
 * site's own file, unaltered (round-two design, "Rules that change"); the link is named by the site's name alone,
 * and the image is decoration.
 */
function IconLink(p: { href: string | null; site: string; mark: string; small: boolean }) {
  if (p.href === null) return null;
  return (
    <a className={p.small ? 'link-tile link-tile-small' : 'link-tile'} href={p.href} target="_blank" rel="noopener noreferrer" aria-label={p.site} title={p.site}>
      <img className="link-tile-image" src={p.mark} alt="" />
    </a>
  );
}

/** A coin's icon links: Solscan, DEX Screener and GeckoTerminal, each apart; nothing at all for a mint that is not an address. */
export function LinkIcons(p: { mint: string; topPool: string | null; small?: boolean }) {
  const explorer = links.explorerToken(p.mint);
  if (explorer === null) return null;
  const small = p.small === true;
  return (
    <span className={small ? 'link-icons link-icons-small' : 'link-icons'}>
      <IconLink href={explorer} site="Solscan" mark={solscanMark} small={small} />
      <IconLink href={links.dexScreener(p.topPool, p.mint)} site="DEX Screener" mark={dexScreenerMark} small={small} />
      <IconLink href={links.geckoTerminal(p.topPool, p.mint)} site="GeckoTerminal" mark={geckoTerminalMark} small={small} />
    </span>
  );
}

/** A token's explorer link alone, as the Solscan icon. */
export function ExplorerIcon(p: { address: string }) {
  return <IconLink href={links.explorerToken(p.address)} site="Solscan" mark={solscanMark} small={false} />;
}

const COPIED_MS = 2500;

/** Copies an address to the clipboard and says whether it worked. */
export function CopyAddress(p: { address: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const t = setTimeout(() => setState('idle'), COPIED_MS);
    return () => clearTimeout(t);
  }, [state]);
  const copy = (): void => {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard === undefined) {
      setState('failed');
      return;
    }
    clipboard.writeText(p.address).then(
      () => setState('copied'),
      () => setState('failed'),
    );
  };
  return (
    <>
      <button type="button" className="text-button" onClick={copy}>
        Copy address
      </button>
      <span className="copy-state" role="status">
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : ''}
      </span>
    </>
  );
}

/** An address shortened, with its copy button and its explorer icon. */
export function AddressLine(p: { address: string }) {
  return (
    <span className="address-line">
      <span className="address">{shortAddress(p.address)}</span>
      <CopyAddress address={p.address} />
      <ExplorerIcon address={p.address} />
    </span>
  );
}

/** A memecoin's links: its icon links, then each DEX it is on whose page pattern is known, once each, as text. */
export function CoinLinks(p: { mint: string; topPool: string | null; dexIds: Array<string | null> }) {
  const dexes = new Map<string, string>();
  for (const id of p.dexIds) {
    const d = links.dex(id, p.mint, p.topPool);
    // Every label is a DEX's name; the link says "Open on", never anything about trading.
    if (d !== null && !dexes.has(d.url)) dexes.set(d.url, `Open on ${d.label}`);
  }
  return (
    <span className="coin-links">
      <LinkIcons mint={p.mint} topPool={p.topPool} />
      {[...dexes].map(([url, label]) => (
        <ExternalLink key={url} href={url}>
          {label}
        </ExternalLink>
      ))}
    </span>
  );
}
