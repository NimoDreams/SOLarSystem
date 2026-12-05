import type { ComponentType } from 'react';
import { useData } from '../data/store.js';
import { useView } from '../state/useView.js';
import type { Tab } from '../state/url.js';
import { PANEL_ID, tabId, Tabs } from './Tabs.js';
import { AsteroidsTab } from './tabs/AsteroidsTab.js';
import { MoonsTab } from './tabs/MoonsTab.js';
import { PlanetsTab } from './tabs/PlanetsTab.js';
import { StarsTab } from './tabs/StarsTab.js';
import './table.css';

const PANELS: Record<Tab, ComponentType> = {
  planets: PlanetsTab,
  moons: MoonsTab,
  asteroids: AsteroidsTab,
  stars: StarsTab,
};

/** The four tables: the tab names and the active tab. */
export function TablesPage() {
  const { view, set } = useView();
  const { meta } = useData();
  const Panel = PANELS[view.tab];
  return (
    <div className="tables-page">
      <Tabs active={view.tab} onSelect={(tab) => set({ tab })} />
      <div className="tab-panel" id={PANEL_ID} role="tabpanel" aria-labelledby={tabId(view.tab)}>
        {meta === null ? <p className="table-note">Loading the latest data.</p> : <Panel key={view.tab} />}
      </div>
    </div>
  );
}
