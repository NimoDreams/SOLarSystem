// The search box (design section 6, "Search"): a combobox over companies at once and memecoins once the tables are
// in. Choosing a result selects it in the sky (closing the tables' drawer) or opens its panel on the tables page.
// The query is the box's own: it is not in the URL.
import { cleanText } from '@solarsystem/shared';
import { useEffect, useId, useMemo, useRef, useState, type JSX, type KeyboardEvent, type RefObject } from 'react';
import { useData, useStore } from '../data/store.js';
import { useView } from '../state/useView.js';
import { buildIndex, search, SEARCH, type SearchEntry } from './search.js';
import '../cards/cards.css';
import './search.css';

const LOADING = 'Memecoins are loading.';
const UNAVAILABLE = 'Memecoins could not be loaded; showing companies only.';
const NOTHING = 'Nothing matches.';

const isField = (t: EventTarget | null): boolean =>
  t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement || (t instanceof HTMLElement && t.isContentEditable);

/** "/" from anywhere but a field moves the focus to the box, unless How it works covers the page. */
function useSlashFocuses(input: RefObject<HTMLInputElement | null>, howOpen: boolean): void {
  const blocked = useRef(howOpen);
  useEffect(() => {
    blocked.current = howOpen;
  }, [howOpen]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== '/' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (blocked.current || isField(e.target)) return;
      e.preventDefault();
      input.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [input]);
}

export function SearchBox(): JSX.Element {
  const { companies, coins, tablesState } = useData();
  const store = useStore();
  const { view, set } = useView();
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const input = useRef<HTMLInputElement>(null);
  const asked = useRef(false);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  useSlashFocuses(input, view.how !== null);

  // Built once per data version, not per key: over about ten thousand coins it must not hold up typing.
  const index = useMemo(() => buildIndex(companies, coins), [companies, coins]);
  const results = useMemo(() => search(index, query), [index, query]);
  const typed = cleanText(query, SEARCH.maxQuery) !== null;
  const shown = open && results.length > 0;
  const current = shown && active >= 0 && active < results.length ? active : -1;
  const optionId = (i: number): string => `${id}-option-${i}`;

  const said: string[] = [];
  if (open && typed) {
    if (results.length === 0) said.push(NOTHING);
    if (tablesState === 'unavailable') said.push(UNAVAILABLE);
    else if (tablesState !== 'ready') said.push(LOADING);
  }

  const close = (): void => {
    setQuery('');
    setOpen(false);
    setActive(-1);
  };

  const choose = (r: SearchEntry): void => {
    // One history entry: the selection, and the sky in place of the drawer. A running replay is left running.
    set({ company: r.companyId, coin: r.mint, constellation: null, mode: 'sky' });
    close();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape') {
      // The box's own: it never reaches the panel or the sky, so the selection stays.
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (results.length === 0) return;
      e.preventDefault();
      setOpen(true);
      const n = results.length;
      if (e.key === 'ArrowDown') setActive(current < 0 ? 0 : (current + 1) % n);
      else setActive(current < 0 ? n - 1 : (current - 1 + n) % n);
      return;
    }
    if (e.key === 'Enter') {
      if (!shown) return;
      e.preventDefault();
      choose(results[current < 0 ? 0 : current]!);
    }
  };

  return (
    <div className="search">
      <label className="visually-hidden" htmlFor={inputId}>
        Search
      </label>
      <input
        ref={input}
        id={inputId}
        className="search-input"
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls={listId}
        aria-activedescendant={current >= 0 ? optionId(current) : undefined}
        placeholder="company, ticker, memecoin or address"
        maxLength={SEARCH.maxQuery}
        autoComplete="off"
        spellCheck={false}
        value={query}
        onFocus={() => {
          if (!asked.current) {
            asked.current = true;
            store.needTables();
          }
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={onKeyDown}
      />
      {/* Under the box and over what is below it: the results, then what the box has to say. */}
      <div className="search-drop">
        <ul id={listId} className="search-list" role="listbox" aria-label="Search results" hidden={!shown}>
          {shown &&
            results.map((r, i) => (
              <li
                key={`${r.companyId}|${r.mint ?? ''}`}
                id={optionId(i)}
                className="search-option"
                role="option"
                aria-selected={i === current}
                // The focus stays in the box: a press on a row does not blur it first.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(r)}
              >
                <span className="search-title">{r.title}</span> <i className="search-sub">{r.sub}</i>
              </li>
            ))}
        </ul>
        <p className="search-status" role="status">
          {said.join(' ')}
        </p>
      </div>
    </div>
  );
}
