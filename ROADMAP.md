# Massacre — Roadmap

An isometric, turn-based, D&D-style strategy game. 5ft square tiles. Data-driven
(characters, enemies, and rules editable as JSON / sourced from design docs).

**Stack:** TypeScript + Vite + HTML5 Canvas (2D, isometric). Runs in the browser.

---

## Sprint 1 — Move a character along a map  🎯 *(current)*
- Isometric tile renderer (5ft = 1 tile).
- A hand-made cave map (floor + walls).
- One character on the map.
- Click a tile → character pathfinds and walks there (around walls).
- **Done when:** you can click around and walk the character through the map.

## Sprints 2–5 — Playable game: 10 Goblins vs 1 Barbarian  ✅ *(done together)*
Implemented the full **Massacre Ruleset v0.4** (from the .docx) as a playable
turn-based battle. Combines what was originally planned as Sprints 2–5.

- **Data-driven sheets** — `barbarian.json` / `goblin.json` loaded + validated.
- **Abilities** — Extra Hit (spend 1 Power for an extra attack) and Cleave
  (auto: a killing blow spills leftover damage into one adjacent enemy).
- **Combat (player-faced d6):** hero `1d6 + Attack ≥ Defense` to hit, damage
  `1d6 + Damage Added`; on defence `1d6 + Defense ≥ monster Attack`; nat 1/6 rules.
- **Gang-Up** — adjacent goblins buff each other's Attack & damage.
- **Surrounded** — instant-death check at the start of the enemy turn.
- **Monster AI** — advance & attack, Morale tests, Fleeing, Regain Wits.
- **Turn loop** — heroes act, then enemies; Power regen at end of turn.
- **Win/Lose** — clear all goblins, or fall to the horde.
- **UI** — stat cards, action bar, combat log, victory/defeat banner.

## Tooling — Simulation, roll log, manual dice  ✅
- **Simulation mode** — a hero AI plays automatically against the goblins.
- **Batch simulation** — run N games for balance testing; aggregate stats
  (win rate, avg rounds, hero Life on win, goblins killed). For N > 10 the
  first N−10 run headless/fast, the last 10 are watched.
- **Roll Log window** — records every d6 (attack/damage/defence/morale/regain).
- **Manual dice** — click the die to make your own rolls in game mode.

## Tooling — Monster Design Simulator (Designer mode)  ✅
A headless balancing tool (`src/sim/designer.ts`) ported from the Python
reference, sharing the same docx combat resolvers so rules never diverge.
- 1 hero vs N monsters on a 12×12 map (open / walled), kiting hero AI,
  line-of-sight, LOS-gated morale, fleeing escapes, surround death.
- **Evaluate** — reports monster-win % per room over many trials.
- **Auto-Design** — solve one stat (or count) for a target monster-win %.
- New monster abilities for exploration: multi-attack, ranged, regen-life,
  frenzy (additive — they don't change existing rules).
- **Designer mode** UI: presets, stat/ability form, results bars.

## Sprint 6 — Custom tileset & art *(deferred — on hold for now)*
- Replace placeholder diamonds/pawns with a custom tileset + unit art.
- Visual polish, animations.

## Backlog
- Reward generation after kills (random loot).
- Boss-type monster variants (random generation).
- More monster types from the ruleset.
- Party of multiple heroes.
- Movement/attack animation in the real-time loop (currently snaps in tests).

---

### Notes
- Single hero for now; architecture leaves room for a party later.
- Rules/abilities/AI are data-driven — design-doc values map onto JSON.
- The docx (v0.4) is the source of truth; it corrected two earlier JSON values
  (Barbarian Life 6, Goblin Movement 4) and added Goblin Gang-Up 1.
- Grid caveat: a square tile has 8 neighbours, so "Surrounded At 9" can't trigger
  by adjacency alone — Gang-Up already makes 8 goblins lethal. Lower the threshold
  if you want the surround-death to bite directly.
