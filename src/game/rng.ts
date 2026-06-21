// Massacre uses six-sided dice only. This is the single source of randomness,
// seedable so combat can be verified deterministically.

let _next: () => number = Math.random;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seed the RNG for reproducible runs (tests). Pass nothing to reset to random. */
export function setSeed(seed?: number): void {
  _next = seed === undefined ? Math.random : mulberry32(seed);
}

/** Roll one six-sided die: 1..6. */
export function d6(): number {
  return 1 + Math.floor(_next() * 6);
}

/** A float in [0, 1) from the same seedable stream (for placement/sampling). */
export function random(): number {
  return _next();
}
