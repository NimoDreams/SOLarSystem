// A page as a list of roles and names: what assistive technology is told, without the markup around it. Used to hold
// a page equal to a snapshot taken before a change, so that a refactor of the markup cannot change what it says.

const IMPLICIT: Record<string, string> = {
  A: 'link',
  ARTICLE: 'article',
  ASIDE: 'complementary',
  BUTTON: 'button',
  DETAILS: 'group',
  DIALOG: 'dialog',
  FIELDSET: 'group',
  FOOTER: 'contentinfo',
  FORM: 'form',
  HEADER: 'banner',
  LI: 'listitem',
  MAIN: 'main',
  NAV: 'navigation',
  OL: 'list',
  SELECT: 'combobox',
  SUMMARY: 'summary',
  TABLE: 'table',
  TD: 'cell',
  TH: 'columnheader',
  TR: 'row',
  UL: 'list',
};

function roleOf(el: Element): string | null {
  const explicit = el.getAttribute('role');
  if (explicit !== null) return explicit;
  if (/^H[1-6]$/.test(el.tagName)) return `heading${el.tagName.slice(1)}`;
  if (el.tagName === 'A') return el.hasAttribute('href') ? 'link' : null;
  if (el.tagName === 'SECTION') return el.hasAttribute('aria-labelledby') || el.hasAttribute('aria-label') ? 'region' : null;
  if (el.tagName === 'INPUT') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    return type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio' : type === 'number' ? 'spinbutton' : 'textbox';
  }
  return IMPLICIT[el.tagName] ?? null;
}

const squash = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

function nameOf(el: Element, role: string): string {
  const label = el.getAttribute('aria-label');
  if (label !== null) return squash(label);
  const by = el.getAttribute('aria-labelledby');
  if (by !== null) return squash(by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '').join(' '));
  if (el.tagName === 'INPUT' || el.tagName === 'SELECT') {
    const id = el.getAttribute('id');
    const forLabel = id === null ? null : el.ownerDocument.querySelector(`label[for="${id}"]`);
    return squash(forLabel?.textContent ?? el.closest('label')?.textContent ?? el.getAttribute('placeholder'));
  }
  // Containers are named by their label only; their text is their children's.
  if (['list', 'listitem', 'region', 'complementary', 'main', 'banner', 'contentinfo', 'navigation', 'group', 'table', 'tabpanel', 'tablist', 'form'].includes(role)) return '';
  return squash(el.textContent);
}

/** One line per element with a role: indentation for nesting, the role, the name, and the states that matter. */
export function rolesAndNames(root: Element): string {
  const lines: string[] = [];
  const walk = (el: Element, depth: number): void => {
    const role = roleOf(el);
    let next = depth;
    if (role !== null) {
      const states = [
        el.hasAttribute('inert') ? 'inert' : '',
        el.getAttribute('aria-selected') === 'true' ? 'selected' : '',
        el.getAttribute('aria-expanded') !== null ? `expanded=${el.getAttribute('aria-expanded')}` : '',
        el.getAttribute('aria-sort') !== null ? `sort=${el.getAttribute('aria-sort')}` : '',
      ].filter((s) => s !== '');
      lines.push(`${'  '.repeat(depth)}${role} "${nameOf(el, role)}"${states.length > 0 ? ` [${states.join(' ')}]` : ''}`);
      next = depth + 1;
    } else if (el.hasAttribute('inert')) {
      lines.push(`${'  '.repeat(depth)}(inert)`);
      next = depth + 1;
    }
    for (const child of el.children) walk(child, next);
  };
  walk(root, 0);
  return lines.join('\n');
}

/** Every text of the page, in order, one space between runs. */
export const pageText = (root: Element): string => squash(root.textContent);
