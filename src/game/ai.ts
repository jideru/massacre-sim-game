// Monster behaviour helpers — movement planning for the built-in AI.
//
// Normal monsters advance to get adjacent to the nearest hero (then attack,
// handled by the game). Fleeing monsters spend movement getting as far from the
// nearest hero as possible and do not attack.

import type { GridPoint } from "../engine/iso";
import type { TileMap } from "./tilemap";
import { computeReachable, pathToTile, tileKey } from "./reachable";
import { tileDistance } from "./unit";
import type { Unit } from "./unit";

/** Tiles occupied by living units (optionally excluding one), as tileKeys. */
export function occupancy(units: Unit[], except?: Unit): Set<number> {
  const s = new Set<number>();
  for (const u of units) {
    if (!u.alive || u === except) continue;
    s.add(tileKey(u.col, u.row));
  }
  return s;
}

/** Count living units of `kind` adjacent (8-dir) to a tile. */
export function countAdjacentKind(at: GridPoint, units: Unit[], kind: string): number {
  let n = 0;
  for (const u of units) {
    if (u.alive && u.kind === kind && tileDistance(u, at) === 1) n++;
  }
  return n;
}

export function nearestHero(from: GridPoint, heroes: Unit[]): Unit | null {
  let best: Unit | null = null;
  let bd = Infinity;
  for (const h of heroes) {
    if (!h.alive) continue;
    const d = tileDistance(from, h);
    if (d < bd) {
      bd = d;
      best = h;
    }
  }
  return best;
}

/**
 * Path (tiles incl. start) a Normal monster walks this turn: toward the closest
 * empty tile adjacent to the hero, limited by its remaining movement. If it is
 * already adjacent, the path is just its own tile (no move).
 */
export function planAdvance(map: TileMap, monster: Unit, hero: Unit, units: Unit[]): GridPoint[] {
  const blocked = occupancy(units, monster);
  const reach = computeReachable(map, monster.tile, 9999, blocked);

  // Candidate goals: empty, walkable tiles adjacent to the hero.
  let best: GridPoint | null = null;
  let bestDist = Infinity;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const c = hero.col + dc;
      const r = hero.row + dr;
      if (!map.isWalkable(c, r)) continue;
      const k = tileKey(c, r);
      if (blocked.has(k)) continue;
      const d = reach.dist.get(k);
      if (d !== undefined && d < bestDist) {
        bestDist = d;
        best = { col: c, row: r };
      }
    }
  }

  if (!best) return [monster.tile];
  const full = pathToTile(reach, best.col, best.row);
  if (!full) return [monster.tile];
  const steps = Math.min(monster.movementLeft, full.length - 1);
  return full.slice(0, steps + 1);
}

/** Path a Fleeing monster walks: the reachable tile maximizing distance from the hero. */
export function planFlee(map: TileMap, monster: Unit, hero: Unit, units: Unit[]): GridPoint[] {
  const blocked = occupancy(units, monster);
  const reach = computeReachable(map, monster.tile, monster.movementLeft, blocked);

  let best = monster.tile;
  let bestScore = tileDistance(monster.tile, hero);
  for (const key of reach.dist.keys()) {
    const c = key % 10000;
    const r = (key - c) / 10000;
    const score = tileDistance({ col: c, row: r }, hero);
    if (score > bestScore) {
      bestScore = score;
      best = { col: c, row: r };
    }
  }
  const full = pathToTile(reach, best.col, best.row);
  return full ?? [monster.tile];
}
