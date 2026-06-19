// ============================================================================
//  Massacre — Monster Design Simulator (headless)
// ============================================================================
// A balancing tool ported from the Python reference. Simulates 1 hero vs N
// monsters of one type on a 12x12 map (open or walled) and reports the MONSTER
// WIN CHANCE (% of fights the hero dies) over many trials.
//
// The combat math is the Massacre v0.4 docx ruleset — it reuses the SAME pure
// resolvers as the live game (resolveHit / resolveDamage / resolveDefend /
// gangUpBonus from game/combat.ts), so the rules never diverge. The new monster
// abilities (multi-attack, ranged, regen-life, frenzy) are additive options for
// exploring designs; they do not change any existing rule.

import { resolveHit, resolveDamage, resolveDefend, gangUpBonus } from "../game/combat";
import { d6, random } from "../game/rng";

import barbarianData from "../data/barbarian.json";
import goblinData from "../data/goblin.json";

const GRID = 12;
const START = { x: 6, y: 6 };
const ROUND_CAP = 80;

// ---- Specs ----------------------------------------------------------------

export interface Abilities {
  // hero
  extraHit?: number; // power cost for one extra attack per turn
  autoCleave?: boolean; // killing blow spills leftover into one adjacent enemy
  // shared
  multiAttack?: number; // base attacks per turn (default 1)
  // monster
  gangUp?: number; // +1 atk & dmg per (adjacent // rating)
  ranged?: number; // can attack at range R with line of sight (no gang-up)
  regenLife?: number; // regains N life at end of round
  frenzy?: boolean; // +1 atk & dmg once half the starting number are dead
}

export interface Combatant {
  name: string;
  movement: number;
  defense: number;
  attack: number;
  damageAdded: number;
  life: number;
  power: number;
  regen: number;
  surroundedAt?: number; // hero only
  morale?: number; // monster only — holds on d6 >= morale
  regainWits?: number; // monster only — recovers on d6 >= this
  abilities: Abilities;
}

export type Room = "open" | "walled";
export type FightOutcome = "win" | "dead" | "surrounded" | "timeout";

export interface RoomResult {
  monsterWin: number; // % of fights the hero died
  heroWin: number;
  timeout: number;
}

// ---- Geometry / map -------------------------------------------------------

interface Pt {
  x: number;
  y: number;
}
type Walls = Set<string>;

const key = (x: number, y: number) => `${x},${y}`;
const cheb = (a: Pt, b: Pt) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const inBounds = (x: number, y: number) => x >= 0 && x < GRID && y >= 0 && y < GRID;

function makeWalls(kind: Room): Walls {
  const w: Walls = new Set();
  if (kind === "walled") {
    for (let y = 1; y < 7; y++) w.add(key(4, y));
    for (let y = 5; y < 11; y++) w.add(key(8, y));
  }
  return w;
}

const passable = (x: number, y: number, walls: Walls) => inBounds(x, y) && !walls.has(key(x, y));

function neighbors(p: Pt, walls: Walls): Pt[] {
  const out: Pt[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (dx === 0 && dy === 0) continue;
      const x = p.x + dx;
      const y = p.y + dy;
      if (passable(x, y, walls)) out.push({ x, y });
    }
  }
  return out;
}

function bfsDist(src: Pt, walls: Walls): Map<string, number> {
  const dist = new Map<string, number>([[key(src.x, src.y), 0]]);
  const q: Pt[] = [src];
  while (q.length) {
    const c = q.shift()!;
    const cd = dist.get(key(c.x, c.y))!;
    for (const n of neighbors(c, walls)) {
      const k = key(n.x, n.y);
      if (!dist.has(k)) {
        dist.set(k, cd + 1);
        q.push(n);
      }
    }
  }
  return dist;
}

function reachable(start: Pt, move: number, walls: Walls, occ: Set<string>): Pt[] {
  const dist = new Map<string, number>([[key(start.x, start.y), 0]]);
  const q: Pt[] = [start];
  const out: Pt[] = [start];
  while (q.length) {
    const c = q.shift()!;
    const cd = dist.get(key(c.x, c.y))!;
    if (cd >= move) continue;
    for (const n of neighbors(c, walls)) {
      const k = key(n.x, n.y);
      if (!dist.has(k) && !occ.has(k)) {
        dist.set(k, cd + 1);
        q.push(n);
        out.push(n);
      }
    }
  }
  return out;
}

/** Bresenham line of sight — blocked only by walls strictly between a and b. */
function los(a: Pt, b: Pt, walls: Walls): boolean {
  let x = a.x;
  let y = a.y;
  const dx = Math.abs(b.x - x);
  const dy = Math.abs(b.y - y);
  const sx = x < b.x ? 1 : -1;
  const sy = y < b.y ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    if (!(x === a.x && y === a.y) && !(x === b.x && y === b.y) && walls.has(key(x, y))) return false;
    if (x === b.x && y === b.y) return true;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
}

// ---- Runtime state --------------------------------------------------------

interface HeroState {
  spec: Combatant;
  life: number;
  power: number;
  maxPower: number;
  x: number;
  y: number;
}

interface Mob {
  x: number;
  y: number;
  alive: boolean;
  fleeing: boolean;
  shaken: boolean;
  life: number;
  maxLife: number;
}

function heroCapacity(hero: HeroState): number {
  const ab = hero.spec.abilities;
  const base = ab.multiAttack ?? 1;
  const extra = ab.extraHit && hero.power >= ab.extraHit ? 1 : 0;
  const perAttack = ab.autoCleave ? 2 : 1;
  return (base + extra) * perAttack;
}

// ---- Hero turn (kiting AI) ------------------------------------------------

function heroTurn(hero: HeroState, mob: Combatant, mobs: Mob[], walls: Walls): void {
  const living = mobs.filter((m) => m.alive);
  const occ = new Set(living.map((m) => key(m.x, m.y)));
  const cap = heroCapacity(hero);

  let best: Pt = { x: hero.x, y: hero.y };
  let bestScore = -Infinity;
  for (const c of reachable({ x: hero.x, y: hero.y }, hero.spec.movement, walls, occ)) {
    const adj = living.filter((m) => cheb(c, m) === 1).length;
    const kills = Math.min(cap, adj);
    const post = Math.max(0, adj - kills);
    const flanks = neighbors(c, walls).length;
    const threat = living.filter((m) => !m.fleeing && cheb(c, m) <= hero.spec.movement).length;
    const score = kills * 3 - post * 5 - flanks * 0.5 - threat * 0.3;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  hero.x = best.x;
  hero.y = best.y;

  const ab = hero.spec.abilities;
  let attacks = ab.multiAttack ?? 1;
  if (ab.extraHit && hero.power >= ab.extraHit) {
    attacks += 1;
    hero.power -= ab.extraHit;
  }

  const killCells: Pt[] = [];
  for (let i = 0; i < attacks; i++) {
    const targets = mobs.filter((m) => m.alive && cheb(hero, m) === 1);
    if (!targets.length) break;
    const tgt = targets.reduce((a, b) => (b.life < a.life ? b : a));
    if (!resolveHit(hero.spec.attack, mob.defense, d6()).hit) continue;
    const dmg = resolveDamage(hero.spec.damageAdded, d6());
    tgt.life -= dmg;
    if (tgt.life <= 0) {
      const leftover = -tgt.life;
      tgt.alive = false;
      killCells.push({ x: tgt.x, y: tgt.y });
      if (ab.autoCleave && leftover > 0) {
        const others = mobs.filter((m) => m.alive && m !== tgt && cheb(hero, m) === 1);
        if (others.length) {
          const second = others.reduce((a, b) => (b.life < a.life ? b : a));
          second.life -= leftover;
          if (second.life <= 0) {
            second.alive = false;
            killCells.push({ x: second.x, y: second.y });
          }
        }
      }
    }
  }

  // LOS-gated morale shock: a living monster that can see a kill becomes shaken.
  for (const kc of killCells) {
    for (const m of mobs) {
      if (m.alive && los({ x: m.x, y: m.y }, kc, walls)) m.shaken = true;
    }
  }

  // Power regenerates at the end of the hero's turn, up to its maximum.
  hero.power = Math.min(hero.maxPower, hero.power + hero.spec.regen);
}

// ---- Monster turn ---------------------------------------------------------

function mobTurn(hero: HeroState, mob: Combatant, mobs: Mob[], walls: Walls, nStart: number): "dead" | "surrounded" | null {
  const ab = mob.abilities;
  const gang = ab.gangUp;
  const rng = ab.ranged;
  const mult = ab.multiAttack ?? 1;
  const hpos = { x: hero.x, y: hero.y };

  let living = mobs.filter((m) => m.alive);

  // Morale: shaken monsters may flee.
  for (const m of living) {
    if (m.shaken && !m.fleeing && mob.morale && d6() < mob.morale) m.fleeing = true;
  }

  // Movement.
  const dist = bfsDist(hpos, walls);
  for (const m of living) {
    for (let s = 0; s < mob.movement; s++) {
      const occupiedBy = (n: Pt) => living.some((o) => o.alive && o !== m && o.x === n.x && o.y === n.y);
      if (m.fleeing) {
        let bestPt: Pt = { x: m.x, y: m.y };
        let bv = dist.get(key(m.x, m.y)) ?? 0;
        for (const n of neighbors(m, walls)) {
          if (occupiedBy(n)) continue;
          const nd = dist.get(key(n.x, n.y)) ?? -1;
          if (nd > bv) {
            bv = nd;
            bestPt = n;
          }
        }
        if (bestPt.x === m.x && bestPt.y === m.y) break;
        m.x = bestPt.x;
        m.y = bestPt.y;
      } else {
        const stop = rng ? rng : 1;
        if (cheb(m, hpos) <= stop && (!rng || los({ x: m.x, y: m.y }, hpos, walls))) break;
        let bestPt: Pt = { x: m.x, y: m.y };
        let bv = dist.get(key(m.x, m.y)) ?? 999;
        for (const n of neighbors(m, walls)) {
          if (n.x === hpos.x && n.y === hpos.y) continue;
          if (occupiedBy(n)) continue;
          const nd = dist.get(key(n.x, n.y)) ?? 999;
          if (nd < bv) {
            bv = nd;
            bestPt = n;
          }
        }
        if (bestPt.x === m.x && bestPt.y === m.y) break;
        m.x = bestPt.x;
        m.y = bestPt.y;
      }
    }
  }

  // Fleeing monsters that reach the map edge escape (leave the battle).
  for (const m of living) {
    if (m.fleeing && (m.x === 0 || m.x === GRID - 1 || m.y === 0 || m.y === GRID - 1)) m.alive = false;
  }
  living = mobs.filter((m) => m.alive);

  // Surround death.
  const adj = living.filter((m) => cheb(m, hpos) === 1).length;
  if (hero.spec.surroundedAt && adj >= hero.spec.surroundedAt) return "surrounded";

  const bonus = gangUpBonus(adj, gang);
  const frenzy = ab.frenzy && living.length <= nStart / 2;
  const fb = frenzy ? 1 : 0;

  // Attacks.
  for (const m of living) {
    if (m.fleeing) continue;
    const inMelee = cheb(m, hpos) === 1;
    const canShoot = !!rng && cheb(m, hpos) <= rng && los({ x: m.x, y: m.y }, hpos, walls);
    if (!inMelee && !canShoot) continue;
    const atkBonus = (inMelee ? bonus : 0) + fb;
    for (let a = 0; a < mult; a++) {
      const need = mob.attack + atkBonus;
      if (!resolveDefend(hero.spec.defense, need, d6()).safe) {
        hero.life -= mob.damageAdded + atkBonus;
      }
    }
  }

  // Monster regen + regain wits.
  for (const m of living) {
    if (ab.regenLife) m.life = Math.min(m.maxLife, m.life + ab.regenLife);
    if (m.fleeing && mob.regainWits && d6() >= mob.regainWits) m.fleeing = false;
  }

  if (hero.life <= 0) return "dead";
  return null;
}

// ---- One fight ------------------------------------------------------------

function sample<T>(pool: T[], k: number): T[] {
  const a = pool.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, k);
}

export function simulateFight(heroSpec: Combatant, monster: Combatant, count: number, kind: Room): FightOutcome {
  const walls = makeWalls(kind);
  const hero: HeroState = {
    spec: heroSpec,
    life: heroSpec.life,
    power: heroSpec.power,
    maxPower: heroSpec.power,
    x: START.x,
    y: START.y,
  };

  const dist0 = bfsDist(START, walls);
  const pool: Pt[] = [];
  for (const [k, d] of dist0) {
    if (d >= 4) {
      const [x, y] = k.split(",").map(Number);
      pool.push({ x, y });
    }
  }
  const mobs: Mob[] = sample(pool, Math.min(count, pool.length)).map((p) => ({
    x: p.x,
    y: p.y,
    alive: true,
    fleeing: false,
    shaken: false,
    life: monster.life,
    maxLife: monster.life,
  }));
  const nStart = mobs.length;

  for (let round = 1; round <= ROUND_CAP; round++) {
    heroTurn(hero, monster, mobs, walls);
    if (mobs.every((m) => !m.alive)) return "win";
    const res = mobTurn(hero, monster, mobs, walls, nStart);
    if (res === "dead" || res === "surrounded") return res;
    if (mobs.every((m) => !m.alive)) return "win";
  }
  return "timeout";
}

// ---- Public API -----------------------------------------------------------

export function evaluate(
  monster: Combatant,
  count: number,
  hero: Combatant = makeBarbarian(),
  trials = 2000,
  rooms: Room[] = ["open", "walled"],
): Record<Room, RoomResult> {
  const out = {} as Record<Room, RoomResult>;
  for (const kind of rooms) {
    let win = 0;
    let monsterWin = 0;
    let timeout = 0;
    for (let i = 0; i < trials; i++) {
      const r = simulateFight(hero, monster, count, kind);
      if (r === "win") win++;
      else if (r === "timeout") timeout++;
      else monsterWin++; // dead or surrounded
    }
    out[kind] = {
      monsterWin: round1((100 * monsterWin) / trials),
      heroWin: round1((100 * win) / trials),
      timeout: round1((100 * timeout) / trials),
    };
  }
  return out;
}

export type SolveKey = keyof Combatant | "count" | "gangUp" | "multiAttack" | "ranged" | "regenLife";

function setStat(monster: Combatant, keyName: SolveKey, value: number): Combatant {
  const m: Combatant = { ...monster, abilities: { ...monster.abilities } };
  if (keyName === "gangUp" || keyName === "multiAttack" || keyName === "ranged" || keyName === "regenLife") {
    m.abilities[keyName] = value;
  } else if (keyName !== "count") {
    (m as unknown as Record<string, number>)[keyName] = value;
  }
  return m;
}

export interface AutoDesignResult {
  solveFor: SolveKey;
  target: number;
  room: Room;
  all: { value: number; monsterWin: number }[];
  bestValue: number;
  achieved: number;
}

export function autoDesign(
  target: number,
  solveFor: SolveKey,
  values: number[],
  monster: Combatant,
  count: number,
  hero: Combatant = makeBarbarian(),
  room: Room = "open",
  trials = 1500,
): AutoDesignResult {
  const all = values.map((v) => {
    const monsterWin =
      solveFor === "count"
        ? evaluate(monster, v, hero, trials, [room])[room].monsterWin
        : evaluate(setStat(monster, solveFor, v), count, hero, trials, [room])[room].monsterWin;
    return { value: v, monsterWin };
  });
  const best = all.reduce((a, b) => (Math.abs(b.monsterWin - target) < Math.abs(a.monsterWin - target) ? b : a));
  return { solveFor, target, room, all, bestValue: best.value, achieved: best.monsterWin };
}

// ---- Factories (synced with the game's JSON sheets) -----------------------

export function makeBarbarian(): Combatant {
  const abil = barbarianData.specialAbilities;
  const extra = abil.find((a) => a.name === "Extra Hit");
  const cleave = abil.find((a) => a.name === "Cleave");
  return {
    name: barbarianData.class,
    movement: barbarianData.movement,
    defense: barbarianData.defenseScore,
    attack: barbarianData.attackScore,
    damageAdded: barbarianData.damageAdded,
    life: barbarianData.life,
    power: barbarianData.powerScore,
    regen: barbarianData.regenerationScore,
    surroundedAt: barbarianData.surroundedAt,
    abilities: {
      multiAttack: 1,
      ...(extra ? { extraHit: extra.powerCost } : {}),
      ...(cleave ? { autoCleave: true } : {}),
    },
  };
}

export function makeGoblin(): Combatant {
  return {
    name: goblinData.name,
    movement: goblinData.movement,
    defense: goblinData.defenseScore,
    attack: goblinData.attackScore,
    damageAdded: goblinData.damageAdded,
    life: goblinData.life,
    power: goblinData.powerScore,
    regen: goblinData.regenerationScore,
    morale: goblinData.morale,
    regainWits: goblinData.regainWits,
    abilities: { gangUp: goblinData.gangUp },
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
