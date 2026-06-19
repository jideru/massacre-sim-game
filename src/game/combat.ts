// Combat resolution — Massacre v0.4. Every roll is an explicit d6 value passed
// in by the caller, so it can come from the RNG (auto / simulation) or from the
// player clicking the die (manual dice). The caller logs each roll.
//
//  - Hero attacks a monster: 1d6 + Attack Score >= target Defense to hit (nat 1
//    always misses, nat 6 always hits). Damage = 1d6 + Damage Added.
//  - Monster attacks a hero: it hits automatically; the hero rolls a defence,
//    1d6 + Defense Score >= monster Attack (+ gang-up) to avoid, else takes the
//    monster's flat Damage (+ gang-up). Nat 1 fails, nat 6 succeeds.
//  - Gang-Up rating G: bonus = floor(adjacentSameType / G), to Attack and damage.
//  - Cleave: a killing blow spills leftover damage into one adjacent enemy.

import type { Unit } from "./unit";

// ---------------------------------------------------------------------------
// Pure rule resolvers (the docx rules as plain numbers). These are the single
// source of truth for combat math — used both by the live game (via the Unit
// wrappers below) and by the headless design simulator (src/sim/designer.ts).
// ---------------------------------------------------------------------------

/** Gang-up bonus for `count` adjacent same-type monsters at rating `rating`. */
export function gangUpBonus(count: number, rating: number | undefined): number {
  if (!rating || rating <= 0) return 0;
  return Math.floor(count / rating);
}

/** An attack hits when 1d6 + Attack >= Defense (nat 1 misses, nat 6 hits). */
export function resolveHit(attackScore: number, defense: number, die: number): { hit: boolean; total: number } {
  const total = die + attackScore;
  const hit = die === 6 || (die !== 1 && total >= defense);
  return { hit, total };
}

/** Damage is 1d6 + Damage Added. */
export function resolveDamage(damageAdded: number, die: number): number {
  return die + damageAdded;
}

/** A defence is safe when 1d6 + Defense >= the attacker's Attack (nat 1 fails, nat 6 succeeds). */
export function resolveDefend(defense: number, attackNeeded: number, die: number): { safe: boolean; total: number } {
  const total = die + defense;
  const safe = die === 6 || (die !== 1 && total >= attackNeeded);
  return { safe, total };
}

export interface HitResult {
  die: number;
  nat1: boolean;
  nat6: boolean;
  total: number;
  needed: number;
  hit: boolean;
}

/** Resolve whether a hero attack lands, given the attack die. */
export function heroHit(attacker: Unit, target: Unit, die: number): HitResult {
  const needed = target.sheet.defenseScore;
  const { hit, total } = resolveHit(attacker.sheet.attackScore, needed, die);
  return { die, nat1: die === 1, nat6: die === 6, total, needed, hit };
}

export interface DamageResult {
  die: number;
  damage: number;
  lifeBefore: number;
  lifeAfter: number;
  killed: boolean;
  leftover: number;
}

/** Apply hero damage to a target, given the damage die. Mutates target.life. */
export function heroDamage(attacker: Unit, target: Unit, die: number): DamageResult {
  const damage = resolveDamage(attacker.sheet.damageAdded, die);
  const lifeBefore = target.life;
  target.life = Math.max(0, lifeBefore - damage);
  const killed = target.life <= 0;
  const leftover = killed ? Math.max(0, damage - lifeBefore) : 0;
  return { die, damage, lifeBefore, lifeAfter: target.life, killed, leftover };
}

export interface DefendResult {
  die: number;
  nat1: boolean;
  nat6: boolean;
  total: number;
  needed: number;
  gangUp: number;
  safe: boolean;
  damage: number;
  lifeBefore: number;
  lifeAfter: number;
  killed: boolean;
}

/** Resolve a hero's defence against a monster, given the defence die. Mutates hero.life. */
export function heroDefend(monster: Unit, hero: Unit, die: number, gangUp: number): DefendResult {
  const needed = monster.sheet.attackScore + gangUp;
  const { safe, total } = resolveDefend(hero.sheet.defenseScore, needed, die);
  const nat1 = die === 1;
  const nat6 = die === 6;

  const lifeBefore = hero.life;
  let damage = 0;
  if (!safe) {
    damage = monster.sheet.damageAdded + gangUp;
    hero.life = Math.max(0, lifeBefore - damage);
  }
  return {
    die,
    nat1,
    nat6,
    total,
    needed,
    gangUp,
    safe,
    damage,
    lifeBefore,
    lifeAfter: hero.life,
    killed: hero.life <= 0,
  };
}

/** Cleave: spill `leftover` damage into one other adjacent enemy. Mutates victim.life. */
export function resolveCleave(
  victim: Unit,
  leftover: number,
): { target: string; damage: number; lifeBefore: number; lifeAfter: number; killed: boolean } {
  const lifeBefore = victim.life;
  victim.life = Math.max(0, lifeBefore - leftover);
  return {
    target: victim.name,
    damage: leftover,
    lifeBefore,
    lifeAfter: victim.life,
    killed: victim.life <= 0,
  };
}
