import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCENE } from '../src/scene/legend.js';
import { ASTEROID_COLUMNS, MOON_COLUMNS, PLANET_COLUMNS, STAR_COLUMNS } from '../src/table/columns.js';

// Source-level checks of rules jsdom cannot lay out: what they protect is measured in a real browser.
const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const css = (file: string): string => readFileSync(join(src, file), 'utf8');
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The declarations of every top-level rule whose selector is exactly `selector`, in source order. */
const rules = (text: string, selector: string): string[] =>
  [...text.matchAll(new RegExp(`(?:^|[}\\n])\\s*${escape(selector)}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]!);
const declares = (body: string, property: string, value: string): boolean =>
  new RegExp(`(?:^|[;{\\s])${escape(property)}\\s*:\\s*${escape(value)}\\s*(?:;|$)`).test(body);

describe('stylesheets', () => {
  it('positions every scroll container that holds visually hidden text, so the hidden spans cannot stretch the page', () => {
    for (const [file, selector] of [
      ['cards/cards.css', '.feed-list'],
      ['cards/cards.css', '.side-panel'],
      ['table/table.css', '.table-scroll'],
      ['how/how.css', '.how-table-wrap'],
    ] as const) {
      expect(rules(css(file), selector).some((b) => declares(b, 'position', 'relative')), selector).toBe(true);
    }
    // The How it works sheet is fixed, which positions it already.
    expect(rules(css('how/how.css'), '.how').some((b) => declares(b, 'position', 'fixed'))).toBe(true);
  });

  it('hides the skip link until it has the focus', () => {
    const base = css('theme/base.css');
    expect(rules(base, '.skip-link').some((b) => declares(b, 'clip-path', 'inset(50%)'))).toBe(true);
    expect(rules(base, '.skip-link:focus').some((b) => declares(b, 'clip-path', 'none'))).toBe(true);
  });

  it('draws the faded badge and the filter placeholder in ink at 55%, not 35%', () => {
    const badge = rules(css('cards/cards.css'), '.tier-badge.tier-faded').join('');
    expect(declares(badge, 'color', 'var(--ink-55)')).toBe(true);
    const placeholder = rules(css('table/table.css'), '.filter input::placeholder').join('');
    expect(declares(placeholder, 'color', 'var(--ink-55)')).toBe(true);
  });

  it('the panel animation slides by its margin, never by a transform, and holds nothing after it ends', () => {
    const cards = css('cards/cards.css');
    const panel = rules(cards, '.panel-card').join('');
    const animation = /(?:^|[;\s])animation\s*:\s*([^;]*)/.exec(panel)?.[1] ?? '';
    expect(animation).toMatch(/\bpanel-in\b/);
    expect(animation).toMatch(/\bbackwards\b/);
    expect(animation).not.toMatch(/\bboth\b|\bforwards\b/);
    const frames = /@keyframes panel-in\s*\{([\s\S]*?)\n\}/.exec(cards)?.[1] ?? '';
    const steps = [...frames.matchAll(/(?:from|to|\d+%)\s*\{([^}]*)\}/g)].map((m) => m[1]!);
    expect(steps).toHaveLength(2);
    // A transform would reach past the panel's right edge while it moves, and make the card a containing block.
    for (const s of steps) expect(s).not.toMatch(/transform|translate/);
    expect(declares(steps[0]!, 'margin-left', '16px')).toBe(true);
    expect(declares(steps[1]!, 'margin-left', '0')).toBe(true);
    // Under reduced motion there is no animation at all.
    expect(cards).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.panel-card,[^{]*\{\s*animation: none;/);
  });

  it('keeps a popover inside the viewport: never wider or taller than it less the margins, and scrolling inside', () => {
    const pop = rules(css('cards/cards.css'), '.popover').join('');
    expect(pop).toMatch(/max-width\s*:[^;]*calc\(100vw - 16px\)/);
    expect(declares(pop, 'max-height', 'calc(100vh - 16px)')).toBe(true);
    expect(declares(pop, 'overflow', 'auto')).toBe(true);
    expect(declares(pop, 'position', 'fixed')).toBe(true);
  });

  it('never lets the side panel scroll sideways: a card sliding in from the right is clipped', () => {
    const panel = rules(css('cards/cards.css'), '.side-panel').join('');
    expect(declares(panel, 'overflow-x', 'hidden')).toBe(true);
    expect(declares(panel, 'overflow-y', 'auto')).toBe(true);
  });

  it('never lets the arrivals list scroll sideways: the hidden text after a row\'s last button is clipped', () => {
    const list = rules(css('cards/cards.css'), '.feed-list').join('');
    expect(declares(list, 'overflow-x', 'hidden')).toBe(true);
    expect(declares(list, 'overflow-y', 'auto')).toBe(true);
  });

  it('asks for dark scrollbars and controls, and a frame as tall as the dynamic viewport', () => {
    expect(rules(css('theme/base.css'), ':root').some((b) => declares(b, 'color-scheme', 'dark'))).toBe(true);
    const frame = rules(css('theme/base.css'), '.frame').join('');
    // The dvh height comes second, so browsers without it keep the vh one.
    expect(frame.indexOf('height: 100vh')).toBeGreaterThanOrEqual(0);
    expect(frame.indexOf('height: 100dvh')).toBeGreaterThan(frame.indexOf('height: 100vh'));
  });
  it('over the sky, a container that only places its children never takes the pointer; the panels do', () => {
    const shell = css('shell/shell.css');
    for (const selector of ['.sky-left', '.sky-side', '.sky-colophon']) {
      expect(rules(shell, selector).some((b) => declares(b, 'pointer-events', 'none')), selector).toBe(true);
    }
    // The panel is the scroll area: it takes the pointer, so the wheel and its scrollbar both scroll it.
    for (const selector of ['.sky-side .side-panel,\n.sky-side .panel-card', '.sky-left .freshness,\n.sky-left .feed', '.sky-colophon > *']) {
      expect(rules(shell, selector).some((b) => declares(b, 'pointer-events', 'auto')), selector).toBe(true);
    }
  });

  it('the drawer keeps the footer\'s strip clear: its foot is the strip, and its rows may shrink to fit above it', () => {
    const shell = css('shell/shell.css');
    expect(rules(shell, '.drawer').join('')).toMatch(/padding:\s*20px 26px var\(--footer-strip\)/);
    expect(rules(shell, '.sky-colophon').join('')).toMatch(/height:\s*var\(--footer-strip\)/);
    expect(rules(shell, '.drawer .table-scroll').some((b) => declares(b, 'min-height', '0'))).toBe(true);
  });

  it('the attribution over the sky has the compass box\'s panel fill behind it, so it stays readable over a globe', () => {
    const shell = css('shell/shell.css');
    expect(rules(shell, '.sky-colophon').some((b) => declares(b, 'background-color', 'var(--panel)'))).toBe(true);
    expect(rules(shell, '.compass').some((b) => declares(b, 'background-color', 'var(--panel)'))).toBe(true);
  });

  it('raises the drawer over 0.5 s on the curve of visual direction 8, and cuts it under reduced motion', () => {
    const shell = css('shell/shell.css');
    for (const selector of ['.drawer', '.drawer-open']) {
      expect(rules(shell, selector).join(''), selector).toMatch(/transition\s*:[^;]*transform 0\.5s cubic-bezier\(0\.2, 0\.7, 0\.2, 1\)/);
    }
    expect(shell).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.drawer,\s*\.drawer-open\s*\{\s*transition: none;/);
  });

  it('draws the compass with classes and presentation attributes only, never a style', () => {
    const source = readFileSync(join(src, 'shell/Compass.tsx'), 'utf8');
    expect(source).not.toMatch(/\bstyle\s*=/);
    // Gold only on HOTTEST NOW, the surge glow, a launch's ring and a constellation's mark.
    const shell = css('shell/shell.css');
    const gold = [...shell.matchAll(/([^{}]+)\{[^}]*var\(--gold(?:-glow)?\)[^}]*\}/g)].map((m) => m[1]!.trim()).filter((sel) => sel.includes('compass'));
    expect(gold.sort()).toEqual(['.compass-glow-core', '.compass-glow-edge', '.compass-hot', '.compass-mark-star', '.compass-ping']);
  });

  it("a launchpad's links column keeps its three small tiles on one line, clear of the volume column by a gap", () => {
    const sheet = css('cards/cards.css');
    const links = rules(sheet, '.launchpad-coins th:last-child,\n.launchpad-coins td:last-child')[0]!;
    // Three 16 px tiles and two 6 px gaps (.link-tile-small, .link-icons-small) fit in the column's width.
    const tile = Number(/width:\s*(\d+)px/.exec(rules(sheet, '.link-tile-small')[0]!)![1]);
    const gap = Number(/gap:\s*(\d+)px/.exec(rules(sheet, '.link-icons-small')[0]!)![1]);
    const width = Number(/(?:^|[;\s])width:\s*(\d+)px/.exec(links)![1]);
    const padding = Number(/padding-left:\s*(\d+)px/.exec(links)![1]);
    expect(padding).toBeGreaterThanOrEqual(8);
    // Every box is border-box (base.css): the padding is inside the width, so the tiles have what is left.
    expect(declares(css('theme/base.css'), 'box-sizing', 'border-box')).toBe(true);
    expect(width - padding).toBeGreaterThanOrEqual(3 * tile + 2 * gap);
    expect(declares(rules(sheet, '.mini-table td')[0]!, 'white-space', 'nowrap')).toBe(true);
  });

  it('cuts nothing in a constellation\'s table of stars: its cells wrap and are not clipped', () => {
    const sheet = css('cards/cards.css');
    const body = rules(sheet, '.constellation-stars th,\n.constellation-stars td,\n.constellation-stars td .text-button')[0]!;
    for (const [p, v] of [['white-space', 'normal'], ['overflow', 'visible'], ['overflow-wrap', 'anywhere'], ['text-overflow', 'clip']]) {
      expect(declares(body, p!, v!), p).toBe(true);
    }
    const widths = [...sheet.matchAll(/\.constellation-stars t[dh][^{]*\{\s*width:\s*(\d+)%/g)].map((m) => Number(m[1]));
    expect(widths.reduce((a, b) => a + b, 0)).toBeLessThan(100);
  });

  it('clips the sky page so nothing can scroll it, and dims the feed to 40% while replaying', () => {
    expect(rules(css('shell/shell.css'), '.sky-page').some((b) => declares(b, 'overflow', 'clip'))).toBe(true);
    expect(rules(css('cards/cards.css'), '.feed-replaying').some((b) => declares(b, 'opacity', '0.4'))).toBe(true);
  });

  it('the scrubber uses gold only for the played bars and LIVE, and moves nothing by a transition', () => {
    const sheet = css('replay/scrubber.css');
    const gold = [...sheet.matchAll(/([^{}]+)\{[^}]*var\(--gold(?:-glow)?\)[^}]*\}/g)].map((m) => m[1]!.trim());
    expect(gold.sort()).toEqual(['.scrub-bar', '.scrub-live']);
    expect(sheet).not.toMatch(/transition|animation/);
  });

  it('the strip page grows with its content: at least one screen tall, the workspace one screen less the footer, the footer after them', () => {
    const shell = css('shell/shell.css');
    const frame = rules(shell, '.frame.frame-strip').join('');
    expect(declares(frame, 'height', 'auto')).toBe(true);
    expect(declares(frame, 'min-height', '100dvh')).toBe(true);
    const workspace = rules(shell, '.frame-strip .workspace').join('');
    expect(declares(workspace, 'flex', 'none')).toBe(true);
    // The frame's top padding (32), the footer's gap (14) and its band (52): scrolled to the end, all of the workspace
    // and the footer are in view.
    expect(declares(workspace, 'height', 'calc(100dvh - 98px)')).toBe(true);
    // The base frame, of the page without a strip, stays one screen tall.
    expect(rules(css('theme/base.css'), '.frame').some((b) => declares(b, 'height', '100dvh'))).toBe(true);
  });

  it('on the strip page the attribution and "How it works" stay in view: a footer stuck to the foot of the window, filled, over the panel and under the search results', () => {
    const shell = css('shell/shell.css');
    const footer = rules(shell, '.frame-strip .colophon').join('');
    expect(declares(footer, 'position', 'sticky')).toBe(true);
    expect(declares(footer, 'bottom', '0')).toBe(true);
    // Filled, so a table scrolling under it is never drawn through its text.
    expect(declares(footer, 'background-color', 'var(--paper)')).toBe(true);
    expect(declares(footer, 'height', '52px')).toBe(true);
    expect(declares(footer, 'margin-top', '14px')).toBe(true);
    // The band reaches the page's foot: the frame gives up its bottom padding to it.
    expect(rules(shell, '.frame.frame-strip').some((b) => declares(b, 'padding-bottom', '0'))).toBe(true);
    const z = (text: string, selector: string): number => Number(/z-index\s*:\s*(\d+)/.exec(rules(text, selector).join(''))?.[1]);
    const panel = Number(/\.workspace-panel \.side-panel\s*\{[^}]*z-index\s*:\s*(\d+)/.exec(css('theme/base.css'))?.[1]);
    const popover = z(css('cards/cards.css'), '.popover');
    const footerZ = z(shell, '.frame-strip .colophon');
    const drop = z(css('search/search.css'), '.search-drop');
    const rulesZ = z(shell, '.frame-strip::before,\n.frame-strip::after');
    // The narrow panel (20) < the footer < the double rule < the search results < a popover (30).
    expect(panel).toBe(20);
    expect(popover).toBe(30);
    expect(footerZ).toBeGreaterThan(panel);
    expect(rulesZ).toBeGreaterThan(footerZ);
    expect(drop).toBeGreaterThan(rulesZ);
    expect(drop).toBeLessThan(popover);
    // The page without a strip keeps its footer in the flow.
    expect(rules(css('theme/base.css'), '.colophon').join('')).not.toMatch(/position|z-index/);
  });

  it('the search results open over the narrow panel and under a popover', () => {
    const drop = Number(/z-index\s*:\s*(\d+)/.exec(rules(css('search/search.css'), '.search-drop').join(''))?.[1]);
    expect(drop).toBeGreaterThan(20);
    expect(drop).toBeLessThan(30);
  });

  it('keeps the search box\'s empty status line rendered, hidden as .visually-hidden, so a screen reader hears its first words', () => {
    const search = css('search/search.css');
    const empty = rules(search, '.search-status:empty').join('');
    expect(declares(empty, 'display', 'none')).toBe(false);
    expect(declares(empty, 'clip-path', 'inset(50%)')).toBe(true);
    expect(declares(empty, 'position', 'absolute')).toBe(true);
  });

  it('nothing the strip\'s sky draws shows outside the inner rule: the sky sits inside it, clipped', () => {
    const shell = css('shell/shell.css');
    expect(rules(shell, '.sky-strip > .sky-view').some((b) => declares(b, 'inset', '5px'))).toBe(true);
    expect(rules(shell, '.sky-strip::after').some((b) => declares(b, 'inset', '4px'))).toBe(true);
    expect(rules(css('scene/scene.css'), '.sky-view').some((b) => declares(b, 'overflow', 'hidden'))).toBe(true);
  });
});

describe('the table column widths', () => {
  it('the FDV mark sets its own line-height, so a row holding it stays one 30 px line (final review of the close-up round)', () => {
    const mark = rules(css('table/table.css'), '.fdv-mark').join('');
    expect(declares(mark, 'line-height', '1')).toBe(true);
  });

  it('every column of every table has a width rule, as the tables are laid out fixed', () => {
    const ids = new Set([...PLANET_COLUMNS, ...STAR_COLUMNS, ...MOON_COLUMNS, ...ASTEROID_COLUMNS].map((c) => c.id));
    const missing = [...ids].filter((id) => !rules(css('table/table.css'), `.col-${id}`).some((b) => /(?:^|[;{\s])width\s*:\s*\d+px/.test(b)));
    expect(missing).toEqual([]);
  });
});

describe('the memecoin card beside the planet card on the wide sky (close-up round, 7)', () => {
  /** The body of the `@media (min-width: Npx)` block of a sheet, and N; empty when there is none. */
  function wide(text: string): { px: number; body: string } {
    const m = /@media \(min-width: (\d+)px\) \{\n([\s\S]*?)\n\}/.exec(text);
    return m === null ? { px: Number.NaN, body: '' } : { px: Number(m[1]), body: m[2]! };
  }
  const shell = css('shell/shell.css');
  const cards = css('cards/cards.css');

  it('holds the widths, the gap, the edge and the breakpoint SCENE holds', () => {
    expect(rules(shell, '.sky-page').some((b) => declares(b, '--edge', `${SCENE.sideEdge}px`))).toBe(true);
    expect(rules(shell, '.sky-side').some((b) => declares(b, 'width', `${SCENE.sideWidth}px`))).toBe(true);
    expect(rules(shell, '.sky-search').some((b) => declares(b, 'width', `${SCENE.sideWidth}px`))).toBe(true);
    expect(wide(shell).px).toBe(SCENE.sideBySideMinWidth);
    expect(wide(cards).px).toBe(SCENE.sideBySideMinWidth);
    const two = rules(wide(shell).body, '.sky-side .side-panel-two').join('');
    expect(declares(two, 'grid-template-columns', `${SCENE.coinCardWidth}px ${SCENE.sideWidth}px`)).toBe(true);
    expect(declares(two, 'column-gap', `${SCENE.sideGap}px`)).toBe(true);
    expect(declares(two, 'width', `${SCENE.coinCardWidth + SCENE.sideGap + SCENE.sideWidth}px`)).toBe(true);
    // The hairline spans the gap, from the memecoin card's right edge.
    const line = rules(wide(shell).body, '.sky-side .side-panel-two::after').join('');
    expect(declares(line, 'left', `${SCENE.coinCardWidth}px`)).toBe(true);
    expect(declares(line, 'width', `${SCENE.sideGap}px`)).toBe(true);
    expect(declares(line, 'border-top', '1px solid var(--ink-35)')).toBe(true);
  });

  it('stands the memecoin card left of the planet card, top-aligned, each scrolling by itself; only the cards take the pointer', () => {
    const body = wide(shell).body;
    const two = rules(body, '.sky-side .side-panel-two').join('');
    expect(declares(two, 'display', 'grid')).toBe(true);
    expect(declares(two, 'align-items', 'start')).toBe(true);
    // Its right edge stays the column's: it reaches out to the left.
    expect(declares(two, 'align-self', 'flex-end')).toBe(true);
    // The sky between and below the cards takes the pointer; the panel no longer scrolls, sideways or down.
    expect(declares(two, 'pointer-events', 'none')).toBe(true);
    expect(declares(two, 'overflow', 'hidden')).toBe(true);
    const each = rules(body, '.sky-side .side-panel-two > .panel-card').join('');
    for (const [p, v] of [['grid-row', '1'], ['max-height', '100%'], ['overflow-y', 'auto'], ['overflow-x', 'hidden'], ['pointer-events', 'auto'], ['position', 'relative']]) {
      expect(declares(each, p!, v!), p).toBe(true);
    }
    expect(declares(rules(body, '.sky-side .side-panel-two > .token-card').join(''), 'grid-column', '1')).toBe(true);
    expect(declares(rules(body, '.sky-side .side-panel-two > .panel-card:first-child').join(''), 'grid-column', '2')).toBe(true);
    // A card still slides in by its margin: nothing here moves it by a transform.
    expect(body).not.toMatch(/transform|translate/);
  });

  it('gives the memecoin card beside it the quieter look: its padding, a 35% border, no inset rule, smaller title and figures', () => {
    const look = rules(wide(cards).body, '.sky-side .side-panel-two > .token-card').join('');
    expect(declares(look, 'padding', '13px 15px')).toBe(true);
    expect(declares(look, 'border', '1px solid var(--ink-35)')).toBe(true);
    expect(declares(look, 'box-shadow', 'none')).toBe(true);
    expect(declares(look, '--size-panel-title', '19px')).toBe(true);
    expect(declares(look, '--size-panel-value', '15.5px')).toBe(true);
    // The title and the figures read those sizes.
    expect(declares(rules(cards, '.card-title').join(''), 'font-size', 'var(--size-panel-title)')).toBe(true);
    expect(declares(rules(cards, '.figure-value').join(''), 'font-size', 'var(--size-panel-value)')).toBe(true);
  });

  it('under 1100 px, on the strip and on the tables page the cards stack as before: the two columns are only over the wide sky', () => {
    for (const text of [shell, cards]) {
      const outside = text.replace(wide(text).body, '');
      expect(outside).not.toContain('side-panel-two');
    }
    for (const text of [wide(shell).body, wide(cards).body]) {
      for (const m of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)) expect(m[1]!.trim(), m[1]).toMatch(/^\.sky-side \.side-panel-two/);
    }
    // The stacked column keeps its scrolling and its backstop.
    const panel = rules(cards, '.side-panel').join('');
    expect(declares(panel, 'overflow-x', 'hidden')).toBe(true);
    expect(declares(panel, 'overflow-y', 'auto')).toBe(true);
  });
});
