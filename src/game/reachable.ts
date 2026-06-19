// Movement range: a breadth-first flood from the unit's tile, where each step
// (orthogonal OR diagonal) costs 1 movement point. Diagonals can't cut wall
// corners, and tiles occupied by other units are blocked.

import type { GridPoint } from "../engine/iso";
import type { TileMap } from "./tilemap";

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export function tileKey(col: number, row: number): number {
  return row * 10000 + col;
}

export interface Reachable {
  start: GridPoint;
  dist: Map<number, number>; // tileKey -> steps from start
  cameFrom: Map<number, number>; // tileKey -> previous tileKey
}

/**
 * Flood out from `start` up to `maxSteps` movement. `blocked` holds tileKeys of
 * tiles occupied by other units.
 */
export function computeReachable(
  map: TileMap,
  start: GridPoint,
  maxSteps: number,
  blocked: ReadonlySet<number>,
): Reachable {
  const dist = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const startKey = tileKey(start.col, start.row);
  dist.set(startKey, 0);

  const queue: GridPoint[] = [start];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curKey = tileKey(cur.col, cur.row);
    const curDist = dist.get(curKey)!;
    if (curDist >= maxSteps) continue;

    for (const [dx, dy] of DIRS) {
      const nc = cur.col + dx;
      const nr = cur.row + dy;
      const nKey = tileKey(nc, nr);
      if (dist.has(nKey)) continue;
      if (!map.isWalkable(nc, nr)) continue;
      if (blocked.has(nKey)) continue;
      if (dx !== 0 && dy !== 0) {
        // No diagonal corner-cutting through walls.
        if (!map.isWalkable(cur.col + dx, cur.row) || !map.isWalkable(cur.col, cur.row + dy)) {
          continue;
        }
      }
      dist.set(nKey, curDist + 1);
      cameFrom.set(nKey, curKey);
      queue.push({ col: nc, row: nr });
    }
  }

  return { start, dist, cameFrom };
}

/** Reconstruct the path (including start and goal) to a reachable tile, or null. */
export function pathToTile(r: Reachable, col: number, row: number): GridPoint[] | null {
  const goalKey = tileKey(col, row);
  if (!r.dist.has(goalKey)) return null;
  const path: GridPoint[] = [];
  let key: number | undefined = goalKey;
  while (key !== undefined) {
    const c = key % 10000;
    const rr = (key - c) / 10000;
    path.push({ col: c, row: rr });
    key = r.cameFrom.get(key);
  }
  path.reverse();
  return path;
}
