// Official sites of issuers and launchpads, kept by hand. Both lists ship empty.
//
// An entry is added only after every address has been opened and seen to be the real site, and only with the
// owner's yes for that entry. Values are full https:// addresses written here in the source, never built from
// published text. Issuer keys are the issuer ids in the published data; launchpad keys are the `dex` values in
// FACTORIES.

export const ISSUER_SITES: Readonly<Record<string, string>> = {};

export const LAUNCHPAD_SITES: Readonly<Record<string, string>> = {};

/** The address listed for an id, or null: an own entry only, whose value is a plain https address (no user name, password or port). */
export function lookup(list: Readonly<Record<string, string>>, id: string): string | null {
  if (typeof id !== 'string' || !Object.hasOwn(list, id)) return null;
  const value: unknown = list[id];
  if (typeof value !== 'string') return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') return null;
  return value;
}

/** The hand-kept site of an issuer or a launchpad, or null. */
export function siteOf(kind: 'issuer' | 'launchpad', id: string): string | null {
  return lookup(kind === 'issuer' ? ISSUER_SITES : LAUNCHPAD_SITES, id);
}
