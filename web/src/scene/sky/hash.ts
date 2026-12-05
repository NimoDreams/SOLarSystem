/** A repeatable number in [0, 1) from an id and a salt: FNV-1a (32 bit) over `${salt}:${id}`. */
export function hash01(id: string, salt: string): number {
  const s = `${salt}:${id}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}
