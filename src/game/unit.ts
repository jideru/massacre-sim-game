// A live unit on the map: a sheet (its data) plus runtime state — current life,
// current power, movement left this turn, monster status, and smooth on-screen
// movement.

import { gridToScreen } from "../engine/iso";
import type { GridPoint, ScreenPoint } from "../engine/iso";
import type { CharacterSheet } from "./sheet";
import { sheetName } from "./sheet";

export type Faction = "hero" | "enemy";
export type MonsterStatus = "normal" | "fleeing";

let nextId = 1;

export class Unit {
  readonly id: number;
  readonly sheet: CharacterSheet;
  readonly faction: Faction;
  readonly kind: string; // e.g. "barbarian", "goblin" — gang-up groups by this
  readonly color: string;

  // Logical tile.
  col: number;
  row: number;

  // Fractional position for smooth movement.
  private fx: number;
  private fy: number;
  private path: GridPoint[] = [];
  tilesPerSecond = 7;

  // Runtime resources.
  life: number;
  power: number;
  movementLeft: number;
  status: MonsterStatus;

  constructor(sheet: CharacterSheet, faction: Faction, kind: string, col: number, row: number, color: string) {
    this.id = nextId++;
    this.sheet = sheet;
    this.faction = faction;
    this.kind = kind;
    this.color = color;
    this.col = col;
    this.row = row;
    this.fx = col;
    this.fy = row;
    this.life = sheet.life;
    this.power = sheet.powerScore;
    this.movementLeft = sheet.movement;
    this.status = (sheet.status as MonsterStatus) ?? "normal";
  }

  get name(): string {
    return sheetName(this.sheet);
  }

  get alive(): boolean {
    return this.life > 0;
  }

  get tile(): GridPoint {
    return { col: this.col, row: this.row };
  }

  /** Refresh movement for a new turn. (Power regen happens at end of turn.) */
  refreshMovement(): void {
    this.movementLeft = this.sheet.movement;
  }

  /** Regain power up to the maximum, by regenerationScore. */
  regenPower(): void {
    this.power = Math.min(this.sheet.powerScore, this.power + this.sheet.regenerationScore);
  }

  /** Teleport logical + visual position instantly (used by AI resolution / tests). */
  placeAt(col: number, row: number): void {
    this.col = col;
    this.row = row;
    this.fx = col;
    this.fy = row;
    this.path = [];
  }

  setPath(path: GridPoint[]): void {
    this.path = path.slice();
  }

  isMoving(): boolean {
    return this.path.length > 0;
  }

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

  get screen(): ScreenPoint {
    return gridToScreen(this.fx, this.fy);
  }

  get depth(): number {
    return this.fx + this.fy;
  }
}

/** Chebyshev (8-directional) tile distance — adjacency uses this. */
export function tileDistance(a: GridPoint, b: GridPoint): number {
  return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
}

export function isAdjacent(a: GridPoint, b: GridPoint): boolean {
  const d = tileDistance(a, b);
  return d === 1;
}
