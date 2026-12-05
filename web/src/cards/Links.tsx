// Outbound links, built only by shared/src/links.ts, and the address copy button.
import { links } from '@solarsystem/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { shortAddress } from '../format.js';
import './cards.css';

/** An outbound link that opens in a new tab and sends no referrer; nothing at all for a null address. */
export function ExternalLink(p: { href: string | null; children: ReactNode }) {
  if (p.href === null) return null;
  return (
    <a className="external-link" href={p.href} target="_blank" rel="noopener noreferrer">
      {p.children}
    </a>
  );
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

/** An address shortened, with its copy button and its explorer link. */
export function AddressLine(p: { address: string }) {
  return (
    <span className="address-line">
      <span className="address">{shortAddress(p.address)}</span>
      <CopyAddress address={p.address} />
      <ExternalLink href={links.explorerToken(p.address)}>Solscan</ExternalLink>
    </span>
  );
}

/** A memecoin's links: its pool on GeckoTerminal, then each DEX it is on whose page pattern is known, once each. */
export function CoinLinks(p: { mint: string; topPool: string | null; dexIds: Array<string | null> }) {
  const dexes = new Map<string, string>();
  for (const id of p.dexIds) {
    const d = links.dex(id, p.mint, p.topPool);
    // Every label is a DEX's name; the link says "Open on", never anything about trading.
    if (d !== null && !dexes.has(d.url)) dexes.set(d.url, `Open on ${d.label}`);
  }
  return (
    <span className="coin-links">
      <ExternalLink href={p.topPool === null ? null : links.geckoTerminalPool(p.topPool)}>GeckoTerminal</ExternalLink>
      {[...dexes].map(([url, label]) => (
        <ExternalLink key={url} href={url}>
          {label}
        </ExternalLink>
      ))}
    </span>
  );
}
