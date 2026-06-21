// A "sheet" is the data-driven definition of a unit (hero or monster), loaded
// straight from JSON. This mirrors the fields in the design docs / your JSON,
// so editing the JSON changes the game with no code edits.
//
// Fields are intentionally permissive: heroes use `class`, monsters use `name`;
// monsters add `morale`, `status`, `regainWits`. Anything combat-related
// (attackScore/defenseScore/etc.) is carried here but only *resolved* once the
// combat rules from your docx land (see combat.ts).

export interface Saves {
  magic: number;
  poison: number;
  elements: number;
}

export interface SpecialAbility {
  name: string;
  powerCost: number;
  timing?: string;
  description: string;
}

export interface CharacterSheet {
  // Identity (heroes have `class`, monsters have `name`).
  class?: string;
  name?: string;
  level?: number;

  // Core scores.
  movement: number;
  defenseScore: number;
  attackScore: number;
  damageAdded: number;
  life: number;
  powerScore: number;
  regenerationScore: number;

  // Optional / situational.
  surroundedAt?: number;
  gangUp?: number; // monster gang-up rating (see combat)
  morale?: number;
  status?: string;
  regainWits?: number;

  saves: Saves;
  specialAbilities: SpecialAbility[];
}

/** Best display label for a sheet. */
export function sheetName(sheet: CharacterSheet): string {
  return sheet.name ?? sheet.class ?? "Unit";
}

/** Load + lightly validate a sheet from parsed JSON. Throws on missing core fields. */
export function loadSheet(raw: unknown): CharacterSheet {
  const s = raw as Partial<CharacterSheet>;
  const required: (keyof CharacterSheet)[] = [
    "movement",
    "defenseScore",
    "attackScore",
    "damageAdded",
    "life",
    "powerScore",
    "regenerationScore",
  ];
  for (const key of required) {
    if (typeof s[key] !== "number") {
      throw new Error(`Sheet missing numeric field "${String(key)}"`);
    }
  }
  return {
    class: s.class,
    name: s.name,
    level: s.level,
    movement: s.movement!,
    defenseScore: s.defenseScore!,
    attackScore: s.attackScore!,
    damageAdded: s.damageAdded!,
    life: s.life!,
    powerScore: s.powerScore!,
    regenerationScore: s.regenerationScore!,
    surroundedAt: s.surroundedAt,
    gangUp: s.gangUp,
    morale: s.morale,
    status: s.status,
    regainWits: s.regainWits,
    saves: s.saves ?? { magic: 0, poison: 0, elements: 0 },
    specialAbilities: s.specialAbilities ?? [],
  };
}
