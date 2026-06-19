// The game: setup, the round/turn loop, player input, the automated enemy
// phase, simulation mode (hero AI), manual dice, the roll log, and win/lose.

import { screenToTile } from "../engine/iso";
import type { GridPoint } from "../engine/iso";
import { makeArenaMap, ARENA_HERO_START, ARENA_GOBLIN_SPAWNS } from "./tilemap";
import type { TileMap } from "./tilemap";
import { Unit, isAdjacent, tileDistance } from "./unit";
import { loadSheet } from "./sheet";
import { computeReachable, pathToTile, tileKey } from "./reachable";
import type { Reachable } from "./reachable";
import { heroHit, heroDamage, heroDefend, resolveCleave, gangUpBonus } from "./combat";
import { occupancy, countAdjacentKind, planAdvance, planFlee } from "./ai";
import { d6, setSeed } from "./rng";
import { Renderer, clearFrame } from "./renderer";
import type { Camera } from "./renderer";
import { UI } from "../ui/ui";
import type { Phase, Mode } from "../ui/ui";
import type { RollEntry } from "./rolllog";

import barbarianData from "../data/barbarian.json";
import goblinData from "../data/goblin.json";

const ENEMY_STEP_GAP = 0.28; // seconds between goblin actions
const SIM_STEP_GAP = 0.32; // seconds between hero AI actions

type EnemySub = "start" | "resolve";

type Pending =
  | { kind: "hero-attack"; target: Unit }
  | { kind: "hero-damage"; target: Unit }
  | { kind: "defense"; monster: Unit; gangUp: number };

export interface SimResult {
  outcome: "won" | "lost";
  rounds: number;
  heroLife: number;
  goblinsKilled: number;
}

interface Batch {
  active: boolean;
  total: number;
  done: number;
  results: SimResult[];
}

export interface SimSummary {
  games: number;
  wins: number;
  losses: number;
  winRate: number; // 0..1
  avgRounds: number;
  avgHeroLifeWin: number;
  avgKilled: number;
}

const FAST_CHUNK = 60; // fast games resolved per frame
const WATCH_FROM = 10; // last N games are watched (animated)
const BATCH_GAP = 0.8; // seconds to linger on each watched game's result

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

  // Modes / options.
  private mode: Mode = "manual";
  private manualDice = false;
  private simPaused = false;
  private showRollLog = true;

  // Batch simulation.
  private simAmount = 100;
  private batch: Batch = { active: false, total: 0, done: 0, results: [] };
  private batchRecorded = false;
  private batchGapTimer = 0;
  private silent = false; // suppress UI pushes during fast headless resolution

  // Dice + roll log.
  private rolls: RollEntry[] = [];
  private dieValue = 0;
  private pending: Pending | null = null;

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
  private simTimer = 0;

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
      onSetMode: (m) => this.setMode(m),
      onToggleManualDice: () => this.toggleManualDice(),
      onToggleSimPause: () => this.toggleSimPause(),
      onToggleRollLog: () => this.toggleRollLog(),
      onRollDie: () => this.rollDie(),
      onRunSim: (amount) => this.startBatch(amount),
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
    this.pending = null;
    this.rolls = [];
    this.dieValue = 0;
    this.simPaused = false;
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

  // ---- Modes / options -----------------------------------------------------

  private setMode(m: Mode): void {
    if (this.mode === m) return;
    this.mode = m;
    this.batch.active = false;
    if (m === "sim") {
      this.manualDice = false;
      this.pending = null;
    }
    this.simTimer = 0;
    this.pushUI();
  }
  private toggleManualDice(): void {
    if (this.mode !== "manual") return;
    this.manualDice = !this.manualDice;
    this.pushUI();
  }
  private toggleSimPause(): void {
    this.simPaused = !this.simPaused;
    this.pushUI();
  }
  private toggleRollLog(): void {
    this.showRollLog = !this.showRollLog;
    this.pushUI();
  }

  // ---- Roll log ------------------------------------------------------------

  private recordRoll(
    actor: string,
    label: string,
    die: number,
    mod: number,
    total: number,
    vs: number | null,
    outcome: string,
  ): void {
    this.dieValue = die;
    this.rolls.push({
      round: this.round,
      actor,
      label,
      die,
      mod,
      total,
      vs,
      outcome,
      nat: die === 6 ? 6 : die === 1 ? 1 : undefined,
    });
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
    for (const [key, dist] of this.heroReach.dist) if (dist > 0) this.reachKeys.add(key);
    this.attackKeys = new Set();
    if (this.attacksLeft > 0) {
      for (const g of this.goblins()) {
        if (g.alive && isAdjacent(g.tile, this.hero.tile)) this.attackKeys.add(tileKey(g.col, g.row));
      }
    }
  }

  private goblinAt(col: number, row: number): Unit | null {
    for (const g of this.goblins()) if (g.alive && g.col === col && g.row === row) return g;
    return null;
  }

  private onClick(e: MouseEvent): void {
    if (this.mode !== "manual" || this.phase !== "hero" || this.busy() || this.pending) return;
    const tile = this.tileAt(e);
    const target = this.goblinAt(tile.col, tile.row);
    if (target && this.attackKeys.has(tileKey(tile.col, tile.row))) {
      this.beginHeroAttack(target);
      return;
    }
    const key = tileKey(tile.col, tile.row);
    if (this.heroReach && this.reachKeys.has(key)) {
      const path = pathToTile(this.heroReach, tile.col, tile.row);
      const dist = this.heroReach.dist.get(key);
      if (path && dist !== undefined) {
        this.hero.movementLeft -= dist;
        this.hero.setPath(path.slice(1));
      }
    }
  }

  /** Begin an attack: roll now (auto) or wait for the player to click the die. */
  private beginHeroAttack(target: Unit): void {
    if (this.manualDice && this.mode === "manual") {
      this.pending = { kind: "hero-attack", target };
      this.pushUI();
    } else {
      this.doHeroAttackAuto(target);
    }
  }

  private doHeroAttackAuto(target: Unit): void {
    this.applyHeroAttackRoll(target, d6());
    if (this.pending && this.pending.kind === "hero-damage") {
      this.applyHeroDamageRoll(this.pending.target, d6());
    }
  }

  /** Resolve the to-hit step with a given die. May leave a pending damage roll. */
  private applyHeroAttackRoll(target: Unit, die: number): void {
    const hit = heroHit(this.hero, target, die);
    this.recordRoll("Hero", `Attack vs ${target.name}`, die, this.hero.sheet.attackScore, hit.total, hit.needed, hit.hit ? "hit" : "miss");
    if (!hit.hit) {
      this.log.push(`You attack ${target.name}: ${die}+${this.hero.sheet.attackScore}=${hit.total} vs Def ${hit.needed} — miss.`);
      this.attacksLeft--;
      this.pending = null;
      this.recomputeHeroAux();
      this.checkOutcome();
    } else {
      this.pending = { kind: "hero-damage", target };
    }
    this.pushUI();
  }

  /** Resolve the damage step with a given die. */
  private applyHeroDamageRoll(target: Unit, die: number): void {
    const dmg = heroDamage(this.hero, target, die);
    this.recordRoll("Hero", "Damage", die, this.hero.sheet.damageAdded, dmg.damage, null, dmg.killed ? "slain" : `−${dmg.damage} Life`);
    this.log.push(`You hit ${target.name} for ${dmg.damage} (1d6 ${die}+${this.hero.sheet.damageAdded})${dmg.killed ? " — slain!" : ` — ${dmg.lifeAfter} Life left`}.`);
    if (dmg.killed) {
      this.anyGoblinDied = true;
      if (dmg.leftover > 0) this.tryCleave(target, dmg.leftover);
    }
    this.attacksLeft--;
    this.pending = null;
    this.recomputeHeroAux();
    this.checkOutcome();
    this.pushUI();
  }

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
    if (this.phase !== "hero" || this.busy() || this.pending) return;
    if (this.hero.power < 1) return;
    this.hero.power -= 1;
    this.attacksLeft += 1;
    this.log.push("Extra Hit — spent 1 Power for an additional attack.");
    this.recomputeHeroAux();
    this.pushUI();
  }

  private endHeroTurn(): void {
    if (this.phase !== "hero" || this.busy() || this.pending) return;
    this.hero.regenPower();
    this.beginEnemyPhase();
  }

  // ---- The die -------------------------------------------------------------

  /** Player clicked the die. Only meaningful while a roll is pending (manual dice). */
  private rollDie(): void {
    if (!this.pending) return;
    const v = d6();
    const p = this.pending;
    if (p.kind === "hero-attack") this.applyHeroAttackRoll(p.target, v);
    else if (p.kind === "hero-damage") this.applyHeroDamageRoll(p.target, v);
    else this.applyDefenseRoll(p.monster, p.gangUp, v);
  }

  // ---- Enemy phase ---------------------------------------------------------

  private beginEnemyPhase(): void {
    this.phase = "enemy";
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

  private stepEnemyPhase(dt: number): void {
    if (this.pending) return; // awaiting a manual defence roll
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
    if (g.isMoving()) return;

    this.enemyTimer += dt;
    if (this.enemyTimer < ENEMY_STEP_GAP) return;
    this.enemyTimer = 0;

    if (this.enemySub === "start") {
      this.moraleTest(g);
      const path = this.planMove(g);
      g.setPath(path.slice(1));
      this.enemySub = "resolve";
    } else {
      const awaiting = this.resolveEnemyAction(g);
      if (!awaiting) {
        this.enemyIdx++;
        this.enemySub = "start";
        this.checkOutcome();
        this.pushUI();
      }
    }
  }

  private moraleTest(g: Unit): void {
    if (!this.anyGoblinDied || !g.sheet.morale) return;
    const roll = d6();
    const held = roll >= g.sheet.morale;
    this.recordRoll(g.name, "Morale", roll, 0, roll, g.sheet.morale, held ? "holds" : "flees");
    if (!held && g.status === "normal") {
      g.status = "fleeing";
      this.log.push(`${g.name} panics (morale ${roll} < ${g.sheet.morale}) and flees!`);
    }
  }

  private planMove(g: Unit): GridPoint[] {
    return g.status === "fleeing"
      ? planFlee(this.map, g, this.hero, this.units)
      : planAdvance(this.map, g, this.hero, this.units);
  }

  /** Returns true if the action is awaiting a manual defence roll. */
  private resolveEnemyAction(g: Unit): boolean {
    if (g.status === "fleeing") {
      const roll = d6();
      const recovered = g.sheet.regainWits ? roll >= g.sheet.regainWits : false;
      this.recordRoll(g.name, "Regain Wits", roll, 0, roll, g.sheet.regainWits ?? null, recovered ? "recovers" : "stays");
      if (recovered) {
        g.status = "normal";
        this.log.push(`${g.name} regains its nerve (${roll} ≥ ${g.sheet.regainWits}).`);
      }
      return false;
    }
    if (!isAdjacent(g.tile, this.hero.tile)) return false;

    const bonus = gangUpBonus(countAdjacentKind(this.hero.tile, this.units, g.kind), g.sheet.gangUp);
    if (this.manualDice && this.mode === "manual") {
      this.pending = { kind: "defense", monster: g, gangUp: bonus };
      this.pushUI();
      return true;
    }
    this.applyDefenseRoll(g, bonus, d6());
    return false;
  }

  /** Resolve the hero's defence against a monster with a given die. */
  private applyDefenseRoll(monster: Unit, bonus: number, die: number): void {
    const r = heroDefend(monster, this.hero, die, bonus);
    const gangTxt = bonus > 0 ? ` (+${bonus} gang-up)` : "";
    this.recordRoll("Hero", `Defense vs ${monster.name}`, die, this.hero.sheet.defenseScore, r.total, r.needed, r.safe ? "safe" : `−${r.damage} Life`);
    if (r.safe) {
      this.log.push(`${monster.name} attacks${gangTxt}: you defend ${die}+${this.hero.sheet.defenseScore}=${r.total} vs ${r.needed} — safe.`);
    } else {
      this.log.push(`${monster.name} hits you for ${r.damage}${gangTxt}${r.killed ? " — you are slain!" : ` — ${r.lifeAfter} Life left`}.`);
    }
    // If this was a pending manual defence, advance the enemy phase.
    if (this.pending && this.pending.kind === "defense") {
      this.pending = null;
      this.enemyIdx++;
      this.enemySub = "start";
      this.enemyTimer = 0;
    }
    this.checkOutcome();
    this.pushUI();
  }

  private endEnemyPhase(): void {
    if (this.phase === "won" || this.phase === "lost") return;
    this.round++;
    this.log.push(`Round ${this.round}.`);
    this.startHeroTurn();
  }

  /** Resolve a whole enemy phase synchronously (auto dice, snap movement). */
  private resolveEnemyPhaseSync(): void {
    const savedManual = this.manualDice;
    this.manualDice = false;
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
    this.manualDice = savedManual;
  }

  // ---- Simulation (hero AI) ------------------------------------------------

  private simHeroStep(dt: number): void {
    if (this.busy() || this.pending) return;
    this.simTimer += dt;
    if (this.simTimer < SIM_STEP_GAP) return;
    this.simTimer = 0;

    const adj = this.goblins().find((g) => g.alive && isAdjacent(g.tile, this.hero.tile));
    if (adj && this.attacksLeft > 0) {
      this.doHeroAttackAuto(adj);
      return;
    }
    if (adj && this.attacksLeft <= 0 && this.hero.power >= 1) {
      this.tryExtraHit();
      return;
    }
    if (!adj && this.hero.movementLeft > 0) {
      const target = this.nearestGoblin();
      if (target) {
        const path = planAdvance(this.map, this.hero, target, this.units);
        if (path.length > 1) {
          this.hero.movementLeft -= path.length - 1;
          this.hero.setPath(path.slice(1));
          return;
        }
      }
    }
    this.endHeroTurn();
  }

  private nearestGoblin(): Unit | null {
    let best: Unit | null = null;
    let bd = Infinity;
    for (const g of this.goblins()) {
      if (!g.alive) continue;
      const d = tileDistance(g.tile, this.hero.tile);
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    return best;
  }

  // ---- Batch simulation ----------------------------------------------------

  private startBatch(amount: number): void {
    this.simAmount = Math.max(1, Math.min(100000, Math.floor(amount) || 1));
    this.mode = "sim";
    this.simPaused = false;
    this.batch = { active: true, total: this.simAmount, done: 0, results: [] };
    this.batchRecorded = false;
    this.batchGapTimer = 0;
    // If the whole run is watched, set up the first animated game now.
    if (this.simAmount <= WATCH_FROM) this.setup();
    this.pushUI();
  }

  /** Called each frame while a batch is active and not paused. */
  private driveBatch(dt: number): void {
    const remaining = this.batch.total - this.batch.done;
    if (remaining <= 0) {
      this.finishBatch();
      return;
    }

    // Fast (headless) phase: resolve games instantly until only WATCH_FROM remain.
    if (remaining > WATCH_FROM) {
      let c = 0;
      this.silent = true;
      while (this.batch.total - this.batch.done > WATCH_FROM && c++ < FAST_CHUNK) {
        this.batch.results.push(this.runGameFast());
        this.batch.done++;
      }
      this.silent = false;
      if (this.batch.total - this.batch.done <= WATCH_FROM) {
        this.setupForBatchGame(); // begin the watched portion
      }
      this.pushUI();
      return;
    }

    // Watched (animated) phase.
    if (this.phase === "won" || this.phase === "lost") {
      if (!this.batchRecorded) {
        this.batch.results.push(this.currentResult());
        this.batch.done++;
        this.batchRecorded = true;
        this.batchGapTimer = 0;
        this.pushUI();
      }
      this.batchGapTimer += dt;
      if (this.batchGapTimer >= BATCH_GAP) {
        if (this.batch.done >= this.batch.total) this.finishBatch();
        else this.setupForBatchGame();
      }
      return;
    }

    if (this.phase === "hero" && !this.hero.isMoving()) this.simHeroStep(dt);
    if (this.phase === "enemy" && !this.hero.isMoving()) this.stepEnemyPhase(dt);
  }

  private setupForBatchGame(): void {
    this.setup();
    this.batchRecorded = false;
    this.batchGapTimer = 0;
  }

  private finishBatch(): void {
    this.batch.active = false;
    this.pushUI();
  }

  /** Play one full game synchronously (no animation) and return its result. */
  private runGameFast(): SimResult {
    this.silent = true;
    this.setup();
    let guard = 0;
    while (this.hero.alive && this.goblinsAlive() > 0 && guard++ < 500) {
      this.runHeroTurnFast();
      if (!this.hero.alive || this.goblinsAlive() === 0) break;
      this.hero.regenPower();
      this.resolveEnemyPhaseSync();
    }
    const result = this.currentResult();
    this.silent = false;
    return result;
  }

  /** Resolve the hero's whole turn synchronously via the hero AI. */
  private runHeroTurnFast(): void {
    let guard = 0;
    while (this.phase === "hero" && guard++ < 50) {
      const adj = this.goblins().find((g) => g.alive && isAdjacent(g.tile, this.hero.tile));
      if (adj && this.attacksLeft > 0) {
        this.doHeroAttackAuto(adj);
        continue;
      }
      if (adj && this.attacksLeft <= 0 && this.hero.power >= 1) {
        this.tryExtraHit();
        continue;
      }
      if (!adj && this.hero.movementLeft > 0) {
        const target = this.nearestGoblin();
        if (target) {
          const path = planAdvance(this.map, this.hero, target, this.units);
          if (path.length > 1) {
            this.hero.movementLeft -= path.length - 1;
            const end = path[path.length - 1];
            this.hero.placeAt(end.col, end.row);
            continue;
          }
        }
      }
      break;
    }
  }

  private currentResult(): SimResult {
    return {
      outcome: this.hero.alive ? "won" : "lost",
      rounds: this.round,
      heroLife: this.hero.life,
      goblinsKilled: this.goblins().length - this.goblinsAlive(),
    };
  }

  private computeSummary(): SimSummary {
    const r = this.batch.results;
    const games = r.length;
    const wins = r.filter((x) => x.outcome === "won").length;
    const winList = r.filter((x) => x.outcome === "won");
    const avg = (sel: (x: SimResult) => number, list: SimResult[]) =>
      list.length ? list.reduce((a, x) => a + sel(x), 0) / list.length : 0;
    return {
      games,
      wins,
      losses: games - wins,
      winRate: games ? wins / games : 0,
      avgRounds: avg((x) => x.rounds, r),
      avgHeroLifeWin: avg((x) => x.heroLife, winList),
      avgKilled: avg((x) => x.goblinsKilled, r),
    };
  }

  // ---- Outcome -------------------------------------------------------------

  private checkOutcome(): void {
    if (!this.hero.alive) this.phase = "lost";
    else if (this.goblinsAlive() === 0) this.phase = "won";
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
    this.inspected = this.goblinAt(this.hover.col, this.hover.row);
    if (this.mode === "manual" && this.phase === "hero" && this.heroReach && this.reachKeys.has(tileKey(this.hover.col, this.hover.row))) {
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
      this.recomputeHeroAux();
      this.pushUI();
    }

    if (this.batch.active && !this.simPaused) {
      this.driveBatch(dt);
    } else if (this.mode === "manual" && this.phase === "enemy" && !this.hero.isMoving()) {
      this.stepEnemyPhase(dt);
    }

    clearFrame(this.ctx, this.viewW, this.viewH);
    this.renderer.render({
      map: this.map,
      units: this.units,
      hero: this.hero,
      cam: this.cam,
      reachable: this.mode === "manual" && this.phase === "hero" ? this.reachKeys : null,
      hover: this.mode === "manual" && this.phase === "hero" ? this.hover : null,
      previewPath: this.mode === "manual" && this.phase === "hero" ? this.previewPath : null,
      attackable: this.mode === "manual" && this.phase === "hero" ? this.attackKeys : null,
    });

    requestAnimationFrame((next) => this.loop(next));
  }

  private pushUI(): void {
    if (this.silent) return;
    this.ui.update({
      mode: this.mode,
      manualDice: this.manualDice,
      simPaused: this.simPaused,
      showRollLog: this.showRollLog,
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
      rolls: this.rolls,
      dieValue: this.dieValue,
      dieArmed: this.pending !== null,
      simAmount: this.simAmount,
      batchActive: this.batch.active,
      batchTotal: this.batch.total,
      batchDone: this.batch.done,
      batchFast: this.batch.active && this.batch.total - this.batch.done > WATCH_FROM,
      simSummary: this.batch.results.length ? this.computeSummary() : null,
    });
  }

  // ---- Debug / verification hooks -----------------------------------------

  debugState() {
    return {
      mode: this.mode,
      round: this.round,
      phase: this.phase,
      heroLife: this.hero.life,
      heroPower: this.hero.power,
      movementLeft: this.hero.movementLeft,
      attacksLeft: this.attacksLeft,
      goblinsAlive: this.goblinsAlive(),
      rolls: this.rolls.length,
      lastLog: this.log.slice(-6),
    };
  }

  debugSeed(n: number): void {
    setSeed(n);
  }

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

  debugHeroAttackAt(col: number, row: number): boolean {
    const g = this.goblinAt(col, row);
    if (!g || !isAdjacent(g.tile, this.hero.tile) || this.attacksLeft <= 0) return false;
    this.doHeroAttackAuto(g);
    return true;
  }

  debugExtraHit(): void {
    this.tryExtraHit();
  }

  /** Resolve the entire enemy phase synchronously (auto dice, snap movement). */
  debugResolveEnemyPhase() {
    this.hero.regenPower();
    this.resolveEnemyPhaseSync();
    this.pushUI();
    return this.debugState();
  }

  /** Run a batch of N games headlessly and return the aggregate summary (tests). */
  debugRunBatch(n: number): SimSummary {
    const results: SimResult[] = [];
    for (let i = 0; i < n; i++) results.push(this.runGameFast());
    this.batch = { active: false, total: n, done: n, results };
    this.pushUI();
    return this.computeSummary();
  }
}
