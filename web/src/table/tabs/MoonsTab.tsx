import { useEffect, useMemo } from 'react';
import { coinKey } from '../../data/merge.js';
import { useData, useStore } from '../../data/store.js';
import { hasMoonsFile } from '../../data/validate.js';
import { useNow } from '../../state/now.js';
import { useChooseRow } from '../../shell/Drawer.js';
import { useView } from '../../state/useView.js';
import { DEFAULT_VIEW } from '../../state/url.js';
import { coinRows, filterCoins, MOON_COLUMNS, resolveSort, type CoinRow } from '../columns.js';
import { DataTable } from '../DataTable.js';
import { TextFilter } from '../Filters.js';
import { LOADING_TABLES, NO_MATCH, TABLES_UNAVAILABLE } from './copy.js';

const rowKey = (r: CoinRow): string => coinKey(r);

/** Every moon, from moons.json at once; a server that publishes none gives them through the full tables. */
export function MoonsTab() {
  const { view, set } = useView();
  const choose = useChooseRow();
  const { meta, moons, companies, tablesState } = useData();
  const store = useStore();
  const now = useNow();
  const fromTables = meta !== null && !hasMoonsFile(meta);
  useEffect(() => {
    if (fromTables) store.needTables();
  }, [fromTables, store]);

  const all = useMemo(() => coinRows(moons, companies).filter((r) => r.tier === 'moon'), [moons, companies]);
  const rows = useMemo(() => filterCoins(all, { ...DEFAULT_VIEW, q: view.q, tiers: ['moon'] }, now), [all, view.q, now]);
  const sort = resolveSort('moons', MOON_COLUMNS, view.sort);

  if (fromTables && tablesState !== 'ready') {
    return <p className="table-note">{tablesState === 'unavailable' ? TABLES_UNAVAILABLE : LOADING_TABLES}</p>;
  }
  return (
    <>
      <div className="filters">
        <TextFilter />
      </div>
      <DataTable
        label="Moons"
        columns={MOON_COLUMNS}
        rows={rows}
        total={all.length}
        rowKey={rowKey}
        sort={{ col: sort.col.id, desc: sort.desc }}
        onSort={(s) => set({ sort: s })}
        onOpen={(r) => choose({ company: r.companyId, coin: r.mint })}
        now={now}
        empty={NO_MATCH}
      />
    </>
  );
}
