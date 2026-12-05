/** Radius (inner edge) and width of each issuer's ring, innermost first (visual direction 5.2). */
export function issuerRings(radius: number, n: number): Array<{ radius: number; width: number }> {
  if (!(n >= 1)) return [];
  const first = radius + 5;
  if (n <= 2) {
    const width = Math.max(1.6, radius * 0.045);
    const rings = [{ radius: first, width }];
    if (n === 2) rings.push({ radius: radius + 8 + radius * 0.07, width });
    return rings;
  }
  const band = radius + 8 + radius * 0.115 - first;
  const width = Math.max(1, band / (2 * n - 1));
  return Array.from({ length: n }, (_, i) => ({ radius: first + 2 * i * width, width }));
}
