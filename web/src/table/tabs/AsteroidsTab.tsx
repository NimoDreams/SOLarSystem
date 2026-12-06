import { SCHEDULE } from '@solarsystem/shared';
import { useEffect, useMemo } from 'react';
import { coinKey } from '../../data/merge.js';
import { useData, useStore } from '../../data/store.js';
import { every, when } from '../../format.js';
import { useNow } from '../../state/now.js';
import { useChooseRow } from '../../shell/Drawer.js';
import { useView } from '../../state/useView.js';
import { ASTEROID_COLUMNS, coinRows, coinTime, filterCoins, newerFigures, planetLabel, resolveSort, type CoinRow } from '../columns.js';
import { DataTable } from '../DataTable.js';
import { TableSource } from '../TableSource.js';
import { AsteroidFilters, TextFilter } from '../Filters.js';
import { LOADING_TABLES, NO_MATCH, TABLES_UNAVAILABLE } from './copy.js';

const rowKey = (r: CoinRow): string => coinKey(r);
const byText = (a: string, b: string): number => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0);

/** Every memecoin that is not a moon, from the full tables with this minute's figures over them. */
export function AsteroidsTab() {
  const { view, set } = useView();
  const choose = useChooseRow();
  const { coins, companies, tablesState, tablesAsOf, publishedAt } = useData();
  const store = useStore();
  const now = useNow();
  useEffect(() => store.needTables(), [store]);

  const all = useMemo(() => coinRows(coins.filter((c) => c.tier !== 'moon'), companies), [coins, companies]);
  const rows = useMemo(() => filterCoins(all, view, now), [all, view, now]);
  const planets = useMemo(
    () =>
      companies
        .filter((c) => c.kind === 'planet')
        .map((c) => ({ id: c.id, label: planetLabel(c) }))
        .sort((a, b) => byText(a.label, b.label)),
    [companies],
  );
  const origins = useMemo(() => [...new Set(all.flatMap((r) => (r.originDex === null ? [] : [r.originDex])))].sort(byText), [all]);
  const sort = resolveSort('asteroids', ASTEROID_COLUMNS, view.sort);
  // The full list's time, except for what this minute's bodies overwrote.
  const at = useMemo(() => coinTime(tablesAsOf, publishedAt.system), [tablesAsOf, publishedAt.system]);
  const newer = useMemo(() => newerFigures(rows, ASTEROID_COLUMNS, tablesAsOf, publishedAt.system), [rows, tablesAsOf, publishedAt.system]);

  if (tablesState !== 'ready') {
    return <p className="table-note">{tablesState === 'unavailable' ? TABLES_UNAVAILABLE : LOADING_TABLES}</p>;
  }
  return (
    <>
      <p className="table-note">
        {tablesAsOf === null ? 'Full list' : `Full list as of ${when(tablesAsOf)}`}; live figures {every(SCHEDULE.publishSec)}.
      </p>
      <div className="filters">
        <TextFilter />
        <AsteroidFilters planets={planets} origins={origins} />
      </div>
      <TableSource columns={ASTEROID_COLUMNS} at={tablesAsOf} newer={newer} />
      <DataTable
        label="Asteroids"
        columns={ASTEROID_COLUMNS}
        rows={rows}
        total={all.length}
        rowKey={rowKey}
        sort={{ col: sort.col.id, desc: sort.desc }}
        onSort={(s) => set({ sort: s })}
        onOpen={(r) => choose({ company: r.companyId, coin: r.mint })}
        now={now}
        at={at}
        empty={NO_MATCH}
      />
    </>
  );
}
