// Combat resolution — implements the Massacre v0.4 rules directly.
//
//  - Hero attacks a monster: roll 1d6 + Attack Score. If >= the target's Defense
//    Score, it hits. Natural 1 always misses; natural 6 always hits. Damage is
//    1d6 + Damage Added, subtracted from Life.
//  - Monster attacks a hero: the monster hits automatically (never rolls). The
//    hero rolls a defence: 1d6 + Defense Score. If >= the monster's Attack Score
//    (plus gang-up), the blow is avoided; otherwise the hero takes the monster's
//    flat Damage (plus gang-up). Natural 1 always fails; natural 6 always succeeds.
//  - Gang-Up: for a monster with gang-up rating G, every full group of G adjacent
//    monsters of the same type grants each of them +1 Attack and +1 damage vs the
//    target. Bonus = floor(adjacentSameType / G).
//  - Cleave: handled by the caller — when a hero attack kills, leftover damage is
//    passed to one other adjacent enemy (resolveCleave).

import { d6 } from "./rng";
import type { Unit } from "./unit";

export interface HeroAttackResult {
  attacker: string;
  target: string;
  roll: number;
  natural1: boolean;
  natural6: boolean;
  total: number;
  needed: number; // target defense
  hit: boolean;
  damageRoll: number;
  damage: number;
  lifeBefore: number;
  lifeAfter: number;
  killed: boolean;
  cleaveLeftover: number; // damage beyond what was needed to kill
}

export interface MonsterAttackResult {
  attacker: string;
  target: string;
  roll: number;
  natural1: boolean;
  natural6: boolean;
  defenseTotal: number;
  needed: number; // monster attack score + gang-up
  gangUp: number;
  safe: boolean;
  damage: number;
  lifeBefore: number;
  lifeAfter: number;
  killed: boolean;
}

/** Gang-up bonus for `count` adjacent same-type monsters at rating `rating`. */
export function gangUpBonus(count: number, rating: number | undefined): number {
  if (!rating || rating <= 0) return 0;
  return Math.floor(count / rating);
}

/** Hero (player roller) attacks a monster. Mutates target.life. */
export function heroAttack(attacker: Unit, target: Unit): HeroAttackResult {
  const roll = d6();
  const natural1 = roll === 1;
  const natural6 = roll === 6;
  const total = roll + attacker.sheet.attackScore;
  const needed = target.sheet.defenseScore;
  const hit = natural6 || (!natural1 && total >= needed);

  const lifeBefore = target.life;
  let damageRoll = 0;
  let damage = 0;
  let killed = false;
  let cleaveLeftover = 0;

  if (hit) {
    damageRoll = d6();
    damage = damageRoll + attacker.sheet.damageAdded;
    target.life = Math.max(0, lifeBefore - damage);
    killed = target.life <= 0;
    if (killed) cleaveLeftover = Math.max(0, damage - lifeBefore);
  }

  return {
    attacker: attacker.name,
    target: target.name,
    roll,
    natural1,
    natural6,
    total,
    needed,
    hit,
    damageRoll,
    damage,
    lifeBefore,
    lifeAfter: target.life,
    killed,
    cleaveLeftover,
  };
}

/**
 * Cleave: a killing blow spills `leftover` damage into one other adjacent enemy.
 * Direct, no roll, no chaining. Mutates victim.life. Returns the resolution or null.
 */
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

/** A monster attacks a hero. The hero rolls the defence. Mutates hero.life. */
export function monsterAttack(monster: Unit, hero: Unit, gangUp: number): MonsterAttackResult {
  const roll = d6();
  const natural1 = roll === 1;
  const natural6 = roll === 6;
  const defenseTotal = roll + hero.sheet.defenseScore;
  const needed = monster.sheet.attackScore + gangUp;
  const safe = natural6 || (!natural1 && defenseTotal >= needed);

  const lifeBefore = hero.life;
  let damage = 0;
  if (!safe) {
    damage = monster.sheet.damageAdded + gangUp;
    hero.life = Math.max(0, lifeBefore - damage);
  }

  return {
    attacker: monster.name,
    target: hero.name,
    roll,
    natural1,
    natural6,
    defenseTotal,
    needed,
    gangUp,
    safe,
    damage,
    lifeBefore,
    lifeAfter: hero.life,
    killed: hero.life <= 0,
  };
}
