// A single recorded d6 roll, for the roll-log window. Every automated and
// manual roll in the game produces one of these.

export interface RollEntry {
  round: number;
  actor: string; // who rolled (always the player, but labelled by side)
  label: string; // "Attack vs Goblin", "Defense vs Goblin", "Damage", "Morale", ...
  die: number; // raw d6 (1..6)
  mod: number; // modifier added (Attack/Defense/Damage Added, 0 for morale)
  total: number; // die + mod
  vs: number | null; // threshold compared against, or null
  outcome: string; // "hit", "miss", "safe", "−3 Life", "slain", "flees", ...
  nat?: 1 | 6; // natural 1 / 6 highlight
}
