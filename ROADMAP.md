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

## Sprint 2 — Character abilities
- You provide character abilities.
- Characters can perform the given basic abilities.
- Ability data lives in JSON.

## Sprint 3 — Ruleset from docx (basic first version)
- Read the rules from your .docx and implement a first, basic version.
- Translate rules into the JSON data layer (stats, checks, actions).

## Sprint 4 — Add an enemy
- Place an enemy on the map.
- Enemy as a unit with stats/abilities from JSON.

## Sprint 5 — AI ruleset
- Run both enemies and characters from the provided AI ruleset.
- Turn order, decision-making driven by data.

## Sprint 6 — Custom tileset & art
- Replace placeholder tiles with a custom tileset.
- Visual polish.

---

### Notes
- Single hero to start; architecture leaves room for a party later.
- Rules/abilities/AI are all data-driven so design docs map onto JSON.
