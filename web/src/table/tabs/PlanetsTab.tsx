import { useMemo } from 'react';
import type { CompanyView } from '../../data/merge.js';
import { useData } from '../../data/store.js';
import { useNow } from '../../state/now.js';
import { useChooseRow } from '../../shell/Drawer.js';
import { useView } from '../../state/useView.js';
import { filterCompanies, PLANET_COLUMNS, resolveSort } from '../columns.js';
import { DataTable } from '../DataTable.js';
import { TableSource } from '../TableSource.js';
import { TextFilter } from '../Filters.js';
import { NO_MATCH } from './copy.js';

const companyKey = (c: CompanyView): string => c.id;

export function PlanetsTab() {
  const { view, set } = useView();
  const choose = useChooseRow();
  const { companies, publishedAt } = useData();
  const now = useNow();
  const all = useMemo(() => companies.filter((c) => c.kind === 'planet'), [companies]);
  const rows = useMemo(() => filterCompanies(all, view), [all, view]);
  const sort = resolveSort('planets', PLANET_COLUMNS, view.sort);
  return (
    <>
      <div className="filters">
        <TextFilter />
      </div>
      <TableSource columns={PLANET_COLUMNS} at={publishedAt.system} />
      <DataTable
        label="Planets"
        columns={PLANET_COLUMNS}
        rows={rows}
        total={all.length}
        rowKey={companyKey}
        sort={{ col: sort.col.id, desc: sort.desc }}
        onSort={(s) => set({ sort: s })}
        onOpen={(c) => choose({ company: c.id })}
        now={now}
        at={publishedAt.system}
        empty={NO_MATCH}
      />
    </>
  );
}
