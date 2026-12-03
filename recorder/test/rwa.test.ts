import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AbortedError } from '../src/aborted.js';
import { AccessEndedError, type CgClient } from '../src/cg.js';
import { openDb, type Db } from '../src/db.js';
import { refreshCompanies, refreshMarkets } from '../src/rwa.js';

const T = Date.parse('2026-12-04T10:00:00Z') / 1000;
const fixture = (n: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'));

interface Fake {
  cg: CgClient;
  calls: string[];
  fail: Set<string>;
  override: Map<string, unknown>;
}
function fake(): Fake {
  const calls: string[] = [];
  const fail = new Set<string>();
  const override = new Map<string, unknown>();
  const cg: CgClient = {
    async get(path, params) {
      calls.push(params?.page ? `${path}?page=${params.page}` : path);
      if (fail.has(path)) throw new Error('boom');
      if (override.has(path)) return path === '/rwas/markets' && params?.page !== 1 ? [] : override.get(path);
      if (path === '/rwas/list') return fixture('rwas-list.json');
      if (path === '/rwas/markets') return params?.page === 1 ? fixture('rwas-markets.json') : [];
      if (path === '/rwas/nvidia') return fixture('rwa-nvidia.json');
      const id = path.slice('/rwas/'.length);
      return { id, symbol: id, name: id, asset_type: 'stock', tokens: [] };
    },
  };
  return { cg, calls, fail, override };
}
const detailCalls = (f: Fake) => f.calls.filter((p) => p.startsWith('/rwas/') && p !== '/rwas/list' && !p.startsWith('/rwas/markets'));
const tokens = (db: Db, id: string) =>
  db.prepare('select * from company_tokens where company_id = ?').all(id) as Array<Record<string, any>>;
const company = (db: Db, id: string) => db.prepare('select * from companies where id = ?').get(id) as Record<string, any>;
const opts = { now: T, full: false, delayMs: 0 };

describe('refreshCompanies abort', () => {
  it('stops between ids with an AbortedError and keeps the progress made', async () => {
    const db = openDb(':memory:');
    const f = fake();
    const ac = new AbortController();
    const inner = f.cg.get.bind(f.cg);
    const cg: CgClient = {
      async get(path, params) {
        const r = await inner(path, params);
        if (path !== '/rwas/list') ac.abort();
        return r;
      },
    };
    await expect(refreshCompanies(cg, db, { ...opts, signal: ac.signal })).rejects.toBeInstanceOf(AbortedError);
    expect((db.prepare('select count(*) n from companies where tokens_fetched_at is not null').get() as { n: number }).n).toBe(1);
    expect((db.prepare('select count(*) n from companies').get() as { n: number }).n).toBe(6);
  });
});

describe('refreshCompanies', () => {
  it('loads the list, fetches details once, and records Solana tokens with issuers', async () => {
    const db = openDb(':memory:');
    const f = fake();
    // the fixture has four tokens with a Solana mint, not two
    expect(await refreshCompanies(f.cg, db, opts)).toEqual({ companies: 6, solanaTokens: 4 });
    expect(tokens(db, 'nvidia').map((t) => t.issuer_name).sort()).toEqual(['Backpack Securities', 'Ondo Finance', 'Securitize', 'xStocks']);
    expect(f.calls.filter((p) => p.startsWith('/rwas/')).length).toBe(1 + 6);
    expect(company(db, 'nvidia')).toMatchObject({ has_solana: 1, tokens_fetched_at: T, asset_type: 'stock', symbol: 'nvda' });
    expect(company(db, '3m')).toMatchObject({ has_solana: 0, tokens_fetched_at: T });
    const n = f.calls.length;
    await refreshCompanies(f.cg, db, { ...opts, now: T + 1 });
    expect(detailCalls(f).length).toBe(6); // nothing new
    expect(f.calls.length).toBe(n + 1); // only the list
  });

  it('full refetches every detail', async () => {
    const db = openDb(':memory:');
    const f = fake();
    await refreshCompanies(f.cg, db, opts);
    await refreshCompanies(f.cg, db, { ...opts, full: true, now: T + 5 });
    expect(detailCalls(f).length).toBe(12);
    expect(company(db, 'nvidia').tokens_fetched_at).toBe(T + 5);
  });

  it('skips a failing id, leaves it unfetched and carries on', async () => {
    const db = openDb(':memory:');
    const f = fake();
    f.fail.add('/rwas/3m');
    expect(await refreshCompanies(f.cg, db, opts)).toEqual({ companies: 6, solanaTokens: 4 });
    expect(company(db, '3m').tokens_fetched_at).toBeNull();
    expect(company(db, 'nvidia').tokens_fetched_at).toBe(T);
    f.fail.clear();
    await refreshCompanies(f.cg, db, { ...opts, now: T + 1 });
    expect(company(db, '3m').tokens_fetched_at).toBe(T + 1);
  });

  it('lets AccessEndedError propagate', async () => {
    const db = openDb(':memory:');
    const f = fake();
    f.cg.get = async () => {
      throw new AccessEndedError('over');
    };
    await expect(refreshCompanies(f.cg, db, opts)).rejects.toBeInstanceOf(AccessEndedError);
  });

  it('replaces a company token set, moves a mint between companies, keeps other fields', async () => {
    const db = openDb(':memory:');
    const f = fake();
    await refreshCompanies(f.cg, db, opts);
    await refreshMarkets(f.cg, db, T);
    const nv = fixture('rwa-nvidia.json');
    nv.tokens = nv.tokens.filter((t: any) => t.id === 'nvidia-xstock');
    f.override.set('/rwas/nvidia', nv);
    // a mint recorded under another company moves to the newer fetch
    db.prepare("update company_tokens set company_id = 'aaon' where mint = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh'").run();
    await refreshCompanies(f.cg, db, { ...opts, full: true, now: T + 9 });
    expect(tokens(db, 'nvidia').map((t) => t.issuer_name)).toEqual(['xStocks']);
    expect(db.prepare('select count(*) n from company_tokens').get()).toEqual({ n: 1 });
    expect(company(db, 'nvidia')).toMatchObject({ price_usd: 149.65, has_solana: 1 });
    expect(company(db, 'aaon').has_solana).toBe(0); // aaon's own detail returned no tokens
  });

  it('never upserts over unlisted companies, and relinks stand-ins whose token is now known', async () => {
    const db = openDb(':memory:');
    const ins = db.prepare("insert into companies (id, symbol, name, unlisted, has_solana) values (?, 'x', 'x', 1, 1)");
    ins.run('unlisted:Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh');
    ins.run('unlisted:OtherMint');
    const f = fake();
    f.override.set('/rwas/list', [{ id: 'unlisted:OtherMint', symbol: 'evil', name: 'evil' }, ...fixture('rwas-list.json')]);
    await refreshCompanies(f.cg, db, opts);
    expect(company(db, 'unlisted:OtherMint')).toMatchObject({ unlisted: 1, symbol: 'x', tokens_fetched_at: null });
    expect(company(db, 'unlisted:Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh')).toBeUndefined(); // relinked into nvidia
  });

  it('skips malformed entries, strips control characters and caps lengths', async () => {
    const db = openDb(':memory:');
    const f = fake();
    f.override.set('/rwas/list', [
      null, 5, 'x', {}, { id: 7 }, { id: '' }, { id: 'unlisted:evil', symbol: 's', name: 'n' },
      { id: 'ok', symbol: 'a\u0000b'.repeat(40), name: 'N\u0007ame'.repeat(100), asset_type: 'stock' },
    ]);
    f.override.set('/rwas/ok', {
      tokens: [
        null, { platforms: null }, { platforms: { solana: 5 } }, { platforms: { solana: 'bad mint!' } },
        { id: 't', symbol: 'T', platforms: { solana: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh' }, issuer_details: { id: 'i', name: 'I\u0000ss'.repeat(100) } },
      ],
    });
    expect(await refreshCompanies(f.cg, db, opts)).toEqual({ companies: 1, solanaTokens: 1 });
    const c = company(db, 'ok');
    expect(c.symbol.length).toBe(24);
    expect(c.name.length).toBe(128);
    expect(c.name + c.symbol).not.toMatch(/[\u0000-\u001f]/);
    expect(tokens(db, 'ok')[0]!.issuer_name.length).toBe(128);
    expect(company(db, 'unlisted:evil')).toBeUndefined();
  });

  it('survives a non-array list', async () => {
    const db = openDb(':memory:');
    const f = fake();
    f.override.set('/rwas/list', { nope: true });
    expect(await refreshCompanies(f.cg, db, opts)).toEqual({ companies: 0, solanaTokens: 0 });
  });

  it('pauses between detail calls using the injected sleep', async () => {
    const db = openDb(':memory:');
    const waits: number[] = [];
    await refreshCompanies(fake().cg, db, { now: T, full: false, sleep: async (ms) => void waits.push(ms) });
    expect(waits.length).toBe(6);
    expect(waits.every((w) => w === 130)).toBe(true);
  });
});

describe('refreshMarkets', () => {
  const seed = (db: Db, ids: string[]) => {
    for (const id of ids) db.prepare('insert into companies (id, symbol, name) values (?, ?, ?)').run(id, id, id);
  };
  const ids = ['gold', 'nvidia', 'circle-internet-group', 'spacex', 'alphabet-class-a'];

  it('updates price, cap and volume, stops at the first empty page', async () => {
    const db = openDb(':memory:');
    const f = fake();
    seed(db, ids);
    expect(await refreshMarkets(f.cg, db, T)).toBe(5);
    expect(company(db, 'nvidia')).toMatchObject({ price_usd: 149.65, market_cap_usd: 413762791, volume_usd: 206464895, markets_updated_at: T });
    expect(f.calls).toEqual(['/rwas/markets?page=1', '/rwas/markets?page=2']);
  });

  it('ignores ids that are not companies', async () => {
    const db = openDb(':memory:');
    seed(db, ['nvidia']);
    expect(await refreshMarkets(fake().cg, db, T)).toBe(1);
    expect(db.prepare('select count(*) n from companies').get()).toEqual({ n: 1 });
  });

  it('leaves missing or non-finite values null, never 0', async () => {
    const db = openDb(':memory:');
    const f = fake();
    seed(db, ['a', 'b', 'c']);
    f.override.set('/rwas/markets', [
      { id: 'a', tokenized_market_data: null },
      { id: 'b', tokenized_market_data: { current_price: 'x', market_cap: null, total_volume: 12 } },
      { id: 'c' },
      null,
      { id: 5 },
    ]);
    expect(await refreshMarkets(f.cg, db, T)).toBe(3);
    expect(company(db, 'a')).toMatchObject({ price_usd: null, market_cap_usd: null, volume_usd: null, markets_updated_at: T });
    expect(company(db, 'b')).toMatchObject({ price_usd: null, market_cap_usd: null, volume_usd: 12 });
    expect(company(db, 'c')).toMatchObject({ price_usd: null });
  });

  it('stops after 40 pages', async () => {
    const db = openDb(':memory:');
    const f = fake();
    seed(db, ['nvidia']);
    f.cg.get = async (_p, params) => {
      f.calls.push(String(params?.page));
      return [fixture('rwas-markets.json')[1]];
    };
    await refreshMarkets(f.cg, db, T);
    expect(f.calls.length).toBe(40);
  });

  it('propagates failures, including AccessEndedError', async () => {
    const db = openDb(':memory:');
    const f = fake();
    f.cg.get = async () => {
      throw new AccessEndedError('over');
    };
    await expect(refreshMarkets(f.cg, db, T)).rejects.toBeInstanceOf(AccessEndedError);
  });
});
