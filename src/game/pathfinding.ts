// A* pathfinding on the tile grid. 8-directional movement (D&D allows diagonals),
// but diagonal moves cannot cut through wall corners.

import type { GridPoint } from "../engine/iso";
import type { TileMap } from "./tilemap";

interface Node {
  col: number;
  row: number;
  g: number; // cost from start
  f: number; // g + heuristic
  parent: Node | null;
}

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

function key(col: number, row: number): number {
  // Map size stays well under 10000 tiles per axis.
  return row * 10000 + col;
}

/** Octile distance heuristic. */
function heuristic(ax: number, ay: number, bx: number, by: number): number {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
}

/**
 * Find a path from start to goal (both inclusive). Returns the list of tiles
 * including the start, or null if unreachable / goal not walkable.
 */
export function findPath(
  map: TileMap,
  start: GridPoint,
  goal: GridPoint,
): GridPoint[] | null {
  if (!map.isWalkable(goal.col, goal.row)) return null;
  if (start.col === goal.col && start.row === goal.row) return [start];

  const open: Node[] = [];
  const openByKey = new Map<number, Node>();
  const closed = new Set<number>();

  const startNode: Node = {
    col: start.col,
    row: start.row,
    g: 0,
    f: heuristic(start.col, start.row, goal.col, goal.row),
    parent: null,
  };
  open.push(startNode);
  openByKey.set(key(start.col, start.row), startNode);

  while (open.length > 0) {
    // Pick the lowest-f node. (Linear scan is fine for our map sizes.)
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const current = open.splice(bestIdx, 1)[0];
    const curKey = key(current.col, current.row);
    openByKey.delete(curKey);
    closed.add(curKey);

    if (current.col === goal.col && current.row === goal.row) {
      return reconstruct(current);
    }

    for (const [dx, dy] of DIRS) {
      const nc = current.col + dx;
      const nr = current.row + dy;
      if (!map.isWalkable(nc, nr)) continue;

      // Prevent diagonal moves through wall corners.
      if (dx !== 0 && dy !== 0) {
        if (!map.isWalkable(current.col + dx, current.row) || !map.isWalkable(current.col, current.row + dy)) {
          continue;
        }
      }

      const nKey = key(nc, nr);
      if (closed.has(nKey)) continue;

      const stepCost = dx !== 0 && dy !== 0 ? Math.SQRT2 : 1;
      const g = current.g + stepCost;

      const existing = openByKey.get(nKey);
      if (existing && g >= existing.g) continue;

      const node: Node = {
        col: nc,
        row: nr,
        g,
        f: g + heuristic(nc, nr, goal.col, goal.row),
        parent: current,
      };
      if (existing) {
        const idx = open.indexOf(existing);
        if (idx >= 0) open.splice(idx, 1);
      }
      open.push(node);
      openByKey.set(nKey, node);
    }
  }

  return null;
}

function reconstruct(node: Node): GridPoint[] {
  const path: GridPoint[] = [];
  let cur: Node | null = node;
  while (cur) {
    path.push({ col: cur.col, row: cur.row });
    cur = cur.parent;
  }
  path.reverse();
  return path;
}
