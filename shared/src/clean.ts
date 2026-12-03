/** Treat NaN, negative and non-finite numbers as 0. */
export const clean = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);
