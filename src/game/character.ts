// A character on the map. Sprint 1 only needs position + smooth movement along
// a path. Later sprints fold in stats, abilities, HP, etc. (data-driven).

import { gridToScreen } from "../engine/iso";
import type { GridPoint, ScreenPoint } from "../engine/iso";

export interface CharacterOptions {
  name?: string;
  color?: string;
  tilesPerSecond?: number;
}

export class Character {
  name: string;
  color: string;
  tilesPerSecond: number;

  // Logical tile (where the character "is" for game rules).
  col: number;
  row: number;

  // Fractional position in grid space, for smooth on-screen movement.
  private fx: number;
  private fy: number;

  // Remaining tiles to walk through (excludes the current tile).
  private path: GridPoint[] = [];

  constructor(col: number, row: number, opts: CharacterOptions = {}) {
    this.col = col;
    this.row = row;
    this.fx = col;
    this.fy = row;
    this.name = opts.name ?? "Hero";
    this.color = opts.color ?? "#5ea0ff";
    this.tilesPerSecond = opts.tilesPerSecond ?? 5;
  }

  setPath(path: GridPoint[]): void {
    this.path = path.slice();
  }

  isMoving(): boolean {
    return this.path.length > 0;
  }

  /** Advance smooth movement. dt is in seconds. */
  update(dt: number): void {
    if (this.path.length === 0) return;

    let budget = this.tilesPerSecond * dt;
    while (budget > 0 && this.path.length > 0) {
      const target = this.path[0];
      const dx = target.col - this.fx;
      const dy = target.row - this.fy;
      const dist = Math.hypot(dx, dy);

      if (dist <= budget || dist === 0) {
        this.fx = target.col;
        this.fy = target.row;
        this.col = target.col;
        this.row = target.row;
        this.path.shift();
        budget -= dist;
      } else {
        this.fx += (dx / dist) * budget;
        this.fy += (dy / dist) * budget;
        budget = 0;
      }
    }
  }

  /** Screen-space center (no camera) of the character's current position. */
  get screen(): ScreenPoint {
    return gridToScreen(this.fx, this.fy);
  }

  /** Depth key for painter's-order sorting against walls. */
  get depth(): number {
    return this.fx + this.fy;
  }
}
