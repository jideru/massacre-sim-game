// The game: setup, the round/turn loop, player input, the automated enemy
// phase, and win/lose — all driven by the Massacre v0.4 rules.

import { screenToTile } from "../engine/iso";
import type { GridPoint } from "../engine/iso";
import { makeArenaMap, ARENA_HERO_START, ARENA_GOBLIN_SPAWNS } from "./tilemap";
import type { TileMap } from "./tilemap";
import { Unit, isAdjacent } from "./unit";
import { loadSheet } from "./sheet";
import { computeReachable, pathToTile, tileKey } from "./reachable";
import type { Reachable } from "./reachable";
import { heroAttack, monsterAttack, resolveCleave, gangUpBonus } from "./combat";
import { occupancy, countAdjacentKind, nearestHero, planAdvance, planFlee } from "./ai";
import { d6, setSeed } from "./rng";
import { Renderer, clearFrame } from "./renderer";
import type { Camera } from "./renderer";
import { UI } from "../ui/ui";
import type { Phase } from "../ui/ui";

import barbarianData from "../data/barbarian.json";
import goblinData from "../data/goblin.json";

const ENEMY_STEP_GAP = 0.28; // seconds between goblin actions, for readability

type EnemySub = "start" | "resolve";

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private renderer: Renderer;
  private ui: UI;

  private map!: TileMap;
  private units: Unit[] = [];
  private hero!: Unit;

  private round = 1;
  private phase: Phase = "hero";
  private attacksLeft = 1;
  private anyGoblinDied = false;
  private log: string[] = [];

  // Hero-turn helpers.
  private heroReach: Reachable | null = null;
  private reachKeys: Set<number> = new Set();
  private attackKeys: Set<number> = new Set();
  private hover: GridPoint | null = null;
  private previewPath: GridPoint[] | null = null;
  private inspected: Unit | null = null;

  // Enemy-phase state machine.
  private enemyOrder: Unit[] = [];
  private enemyIdx = 0;
  private enemySub: EnemySub = "start";
  private enemyTimer = 0;

  private cam: Camera = { x: 0, y: 0 };
  private viewW = 0;
  private viewH = 0;
  private dpr = 1;
  private lastTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");
    this.ctx = ctx;
    this.renderer = new Renderer(ctx);
    this.ui = new UI({
      onExtraHit: () => this.tryExtraHit(),
      onEndTurn: () => this.endHeroTurn(),
      onNewGame: () => this.setup(),
    });

    this.setup();
    this.resize();
    window.addEventListener("resize", () => this.resize());
    canvas.addEventListener("mousemove", (e) => this.onMouseMove(e));
    canvas.addEventListener("mouseleave", () => (this.hover = null));
    canvas.addEventListener("click", (e) => this.onClick(e));
  }

  // ---- Setup ---------------------------------------------------------------

  private setup(): void {
    this.map = makeArenaMap();
    const barbarian = loadSheet(barbarianData);
    const goblin = loadSheet(goblinData);

    this.hero = new Unit(barbarian, "hero", "barbarian", ARENA_HERO_START.col, ARENA_HERO_START.row, "#5ea0ff");
    this.units = [this.hero];
    for (const spawn of ARENA_GOBLIN_SPAWNS) {
      this.units.push(new Unit(goblin, "enemy", "goblin", spawn.col, spawn.row, "#7bbf5a"));
    }

    this.round = 1;
    this.anyGoblinDied = false;
    this.log = [`Round 1 — ${this.goblinsAlive()} goblins close in.`];
    this.startHeroTurn();
  }

  start(): void {
    this.lastTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  private goblins(): Unit[] {
    return this.units.filter((u) => u.faction === "enemy");
  }
  private goblinsAlive(): number {
    return this.goblins().filter((g) => g.alive).length;
  }

  // ---- Hero turn -----------------------------------------------------------

  private startHeroTurn(): void {
    this.phase = "hero";
    this.hero.refreshMovement();
    this.attacksLeft = 1;
    this.recomputeHeroAux();
    this.pushUI();
  }

  private recomputeHeroAux(): void {
    const blocked = occupancy(this.units, this.hero);
    this.heroReach = computeReachable(this.map, this.hero.tile, this.hero.movementLeft, blocked);
    this.reachKeys = new Set();
    for (const [key, dist] of this.heroReach.dist) {
      if (dist > 0) this.reachKeys.add(key);
    }
    this.attackKeys = new Set();
    if (this.attacksLeft > 0) {
      for (const g of this.goblins()) {
        if (g.alive && isAdjacent(g.tile, this.hero.tile)) this.attackKeys.add(tileKey(g.col, g.row));
      }
    }
  }

  private goblinAt(col: number, row: number): Unit | null {
    for (const g of this.goblins()) {
      if (g.alive && g.col === col && g.row === row) return g;
    }
    return null;
  }

  private onClick(e: MouseEvent): void {
    if (this.phase !== "hero" || this.busy()) return;
    const tile = this.tileAt(e);
    const target = this.goblinAt(tile.col, tile.row);
    if (target && this.attackKeys.has(tileKey(tile.col, tile.row))) {
      this.doHeroAttack(target);
      return;
    }
    const key = tileKey(tile.col, tile.row);
    if (this.heroReach && this.reachKeys.has(key)) {
      const path = pathToTile(this.heroReach, tile.col, tile.row);
      const dist = this.heroReach.dist.get(key);
      if (path && dist !== undefined) {
        this.hero.movementLeft -= dist;
        this.hero.setPath(path.slice(1));
        // Recompute reachability after the move animation lands (see loop()).
      }
    }
  }

  private doHeroAttack(target: Unit): void {
    const r = heroAttack(this.hero, target);
    this.attacksLeft--;
    if (!r.hit) {
      this.log.push(`You attack ${r.target}: roll ${r.roll}+${this.hero.sheet.attackScore}=${r.total} vs Def ${r.needed} — miss.`);
    } else {
      this.log.push(
        `You hit ${r.target} for ${r.damage} (1d6 ${r.damageRoll}+${this.hero.sheet.damageAdded})${r.killed ? " — slain!" : ` — ${r.lifeAfter} Life left`}.`,
      );
      if (r.killed) {
        this.anyGoblinDied = true;
        if (r.cleaveLeftover > 0) this.tryCleave(target, r.cleaveLeftover);
      }
    }
    this.recomputeHeroAux();
    this.checkOutcome();
    this.pushUI();
  }

  /** Cleave: spill leftover damage into one other enemy adjacent to the hero. */
  private tryCleave(justKilled: Unit, leftover: number): void {
    for (const g of this.goblins()) {
      if (g.alive && g !== justKilled && isAdjacent(g.tile, this.hero.tile)) {
        const c = resolveCleave(g, leftover);
        this.log.push(`Cleave! ${leftover} spills into ${c.target}${c.killed ? " — slain!" : ` (${c.lifeAfter} Life)`}.`);
        return;
      }
    }
  }

  private tryExtraHit(): void {
    if (this.phase !== "hero" || this.busy()) return;
    if (this.hero.power < 1) return;
    this.hero.power -= 1;
    this.attacksLeft += 1;
    this.log.push("Extra Hit — spent 1 Power for an additional attack.");
    this.recomputeHeroAux();
    this.pushUI();
  }

  private endHeroTurn(): void {
    if (this.phase !== "hero" || this.busy()) return;
    this.hero.regenPower();
    this.beginEnemyPhase();
  }

  // ---- Enemy phase ---------------------------------------------------------

  private beginEnemyPhase(): void {
    this.phase = "enemy";

    // Surround check at the start of the enemy turn.
    const adj = countAdjacentKind(this.hero.tile, this.units, "goblin");
    if (this.hero.sheet.surroundedAt && adj >= this.hero.sheet.surroundedAt) {
      this.hero.life = 0;
      this.log.push(`Surrounded by ${adj} — the barbarian falls!`);
      this.checkOutcome();
      this.pushUI();
      return;
    }

    for (const g of this.goblins()) if (g.alive) g.refreshMovement();
    this.enemyOrder = this.goblins().filter((g) => g.alive);
    this.enemyIdx = 0;
    this.enemySub = "start";
    this.enemyTimer = 0;
    this.pushUI();
  }

  /** Advance the enemy phase one frame (handles timing + animation gating). */
  private stepEnemyPhase(dt: number): void {
    if (this.enemyIdx >= this.enemyOrder.length) {
      this.endEnemyPhase();
      return;
    }
    const g = this.enemyOrder[this.enemyIdx];
    if (!g.alive) {
      this.enemyIdx++;
      this.enemySub = "start";
      return;
    }
    if (g.isMoving()) return; // wait for movement animation

    this.enemyTimer += dt;
    if (this.enemyTimer < ENEMY_STEP_GAP) return;
    this.enemyTimer = 0;

    if (this.enemySub === "start") {
      this.moraleTest(g);
      const path = this.planMove(g);
      g.setPath(path.slice(1)); // animate; logical tile updates on arrival
      this.enemySub = "resolve";
    } else {
      this.resolveEnemyAction(g);
      this.enemyIdx++;
      this.enemySub = "start";
      this.checkOutcome();
      this.pushUI();
    }
  }

  private moraleTest(g: Unit): void {
    if (!this.anyGoblinDied || !g.sheet.morale) return;
    const roll = d6();
    const held = roll >= g.sheet.morale;
    if (!held && g.status === "normal") {
      g.status = "fleeing";
      this.log.push(`${g.name} panics (morale ${roll} < ${g.sheet.morale}) and flees!`);
    }
  }

  private planMove(g: Unit): GridPoint[] {
    const hero = nearestHero(g.tile, [this.hero]);
    if (!hero) return [g.tile];
    return g.status === "fleeing"
      ? planFlee(this.map, g, hero, this.units)
      : planAdvance(this.map, g, hero, this.units);
  }

  private resolveEnemyAction(g: Unit): void {
    if (g.status === "fleeing") {
      const roll = d6();
      if (g.sheet.regainWits && roll >= g.sheet.regainWits) {
        g.status = "normal";
        this.log.push(`${g.name} regains its nerve (${roll} ≥ ${g.sheet.regainWits}).`);
      }
      return;
    }
    if (!isAdjacent(g.tile, this.hero.tile)) return;

    const adj = countAdjacentKind(this.hero.tile, this.units, g.kind);
    const bonus = gangUpBonus(adj, g.sheet.gangUp);
    const r = monsterAttack(g, this.hero, bonus);
    const gangTxt = bonus > 0 ? ` (+${bonus} gang-up)` : "";
    if (r.safe) {
      this.log.push(`${g.name} attacks${gangTxt}: you defend ${r.roll}+${this.hero.sheet.defenseScore}=${r.defenseTotal} vs ${r.needed} — safe.`);
    } else {
      this.log.push(`${g.name} hits you for ${r.damage}${gangTxt}${r.killed ? " — you are slain!" : ` — ${r.lifeAfter} Life left`}.`);
    }
  }

  private endEnemyPhase(): void {
    if (this.phase === "won" || this.phase === "lost") return;
    this.round++;
    this.log.push(`Round ${this.round}.`);
    this.startHeroTurn();
  }

  // ---- Outcome -------------------------------------------------------------

  private checkOutcome(): void {
    if (!this.hero.alive) {
      this.phase = "lost";
    } else if (this.goblinsAlive() === 0) {
      this.phase = "won";
    }
  }

  private busy(): boolean {
    return this.units.some((u) => u.isMoving());
  }

  // ---- Input plumbing ------------------------------------------------------

  private tileAt(e: MouseEvent): GridPoint {
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left - this.cam.x;
    const my = e.clientY - rect.top - this.cam.y;
    return screenToTile(mx, my);
  }

  private onMouseMove(e: MouseEvent): void {
    this.hover = this.tileAt(e);
    const u = this.goblinAt(this.hover.col, this.hover.row);
    this.inspected = u ?? null;
    if (this.phase === "hero" && this.heroReach && this.reachKeys.has(tileKey(this.hover.col, this.hover.row))) {
      this.previewPath = pathToTile(this.heroReach, this.hover.col, this.hover.row);
    } else {
      this.previewPath = null;
    }
  }

  // ---- Loop ----------------------------------------------------------------

  private resize(): void {
    this.dpr = window.devicePixelRatio || 1;
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.cam = this.renderer.computeCamera(this.map, this.viewW, this.viewH);
  }

  private loop(t: number): void {
    const dt = Math.min((t - this.lastTime) / 1000, 0.05);
    this.lastTime = t;

    const wasMoving = this.hero.isMoving();
    for (const u of this.units) u.update(dt);
    if (wasMoving && !this.hero.isMoving()) {
      // Hero finished a move: refresh reachable/attackable for the new tile.
      this.recomputeHeroAux();
      this.pushUI();
    }

    if (this.phase === "enemy" && !this.hero.isMoving()) this.stepEnemyPhase(dt);

    clearFrame(this.ctx, this.viewW, this.viewH);
    this.renderer.render({
      map: this.map,
      units: this.units,
      hero: this.hero,
      cam: this.cam,
      reachable: this.phase === "hero" ? this.reachKeys : null,
      hover: this.phase === "hero" ? this.hover : null,
      previewPath: this.phase === "hero" ? this.previewPath : null,
      attackable: this.phase === "hero" ? this.attackKeys : null,
    });

    requestAnimationFrame((next) => this.loop(next));
  }

  private pushUI(): void {
    this.ui.update({
      round: this.round,
      phase: this.phase,
      hero: this.hero,
      goblinsAlive: this.goblinsAlive(),
      goblinsTotal: this.goblins().length,
      attacksLeft: this.attacksLeft,
      canExtraHit: this.hero.power >= 1,
      busy: this.busy(),
      inspected: this.inspected,
      log: this.log,
    });
  }

  // ---- Debug / verification hooks -----------------------------------------

  debugState() {
    return {
      round: this.round,
      phase: this.phase,
      heroLife: this.hero.life,
      heroPower: this.hero.power,
      movementLeft: this.hero.movementLeft,
      attacksLeft: this.attacksLeft,
      goblinsAlive: this.goblinsAlive(),
      heroTile: this.hero.tile,
      lastLog: this.log.slice(-6),
    };
  }

  debugSeed(n: number): void {
    setSeed(n);
  }

  /** Snap-move the hero to a reachable tile (no animation), for tests. */
  debugMoveHero(col: number, row: number): boolean {
    if (this.phase !== "hero") return false;
    const blocked = occupancy(this.units, this.hero);
    const reach = computeReachable(this.map, this.hero.tile, this.hero.movementLeft, blocked);
    const dist = reach.dist.get(tileKey(col, row));
    if (dist === undefined || dist === 0) return false;
    this.hero.movementLeft -= dist;
    this.hero.placeAt(col, row);
    this.recomputeHeroAux();
    this.pushUI();
    return true;
  }

  /** Attack the goblin at a tile if adjacent. */
  debugHeroAttackAt(col: number, row: number): boolean {
    const g = this.goblinAt(col, row);
    if (!g || !isAdjacent(g.tile, this.hero.tile) || this.attacksLeft <= 0) return false;
    this.doHeroAttack(g);
    return true;
  }

  debugExtraHit(): void {
    this.tryExtraHit();
  }

  /** Resolve the entire enemy phase synchronously (snap movement), for tests. */
  debugResolveEnemyPhase(): ReturnType<Game["debugState"]> {
    this.hero.regenPower();
    this.beginEnemyPhase();
    let guard = 0;
    while (this.phase === "enemy" && guard++ < 1000) {
      if (this.enemyIdx >= this.enemyOrder.length) {
        this.endEnemyPhase();
        break;
      }
      const g = this.enemyOrder[this.enemyIdx];
      if (!g.alive) {
        this.enemyIdx++;
        continue;
      }
      this.moraleTest(g);
      const path = this.planMove(g);
      const end = path[path.length - 1];
      g.placeAt(end.col, end.row);
      this.resolveEnemyAction(g);
      this.enemyIdx++;
      this.checkOutcome();
      if (!this.hero.alive) break;
    }
    // endEnemyPhase() is invoked inside the loop when all goblins have acted.
    this.pushUI();
    return this.debugState();
  }
}
