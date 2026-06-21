# Massacre

An isometric, turn-based skirmish game built on the **Massacre v0.4** ruleset —
a player-faced, d6-only system. Currently: **10 Goblins vs 1 Barbarian**.

Built with **TypeScript + Vite + HTML5 Canvas**. No backend — it's a fully
static single-page app.

## Features

- **Game mode** — isometric arena, click-to-move on a 5ft grid, player-faced
  combat (attack / defence rolls, gang-up, cleave, extra hit), monster AI
  (advance, morale, flee, regain wits), surround death, win/lose.
- **Manual dice** — click the die to make your own rolls.
- **Roll Log** — every d6 recorded with modifiers and outcome.
- **Simulation mode** — a hero AI auto-plays; **batch simulation** runs N games
  for balance stats (for N > 10 the first N−10 run fast/headless, the last 10
  are watched).
- **Designer mode** — a Monster Design Simulator: configure a monster + abilities
  and get its win % per room (open / walled), or auto-solve a stat for a target.

## Develop

```bash
npm install
npm run dev      # starts Vite, prints a local URL
```

## Build

```bash
npm run build    # type-checks, then outputs static files to dist/
npm run preview  # serve the production build locally
```

## Deploy to Vercel

The repo is preconfigured for Vercel ([`vercel.json`](vercel.json)): framework
`vite`, build `npm run build`, output `dist/`. No environment variables needed.

**Option A — Git integration (recommended)**
1. Push this repo to GitHub/GitLab/Bitbucket.
2. In the Vercel dashboard: **Add New… → Project → Import** the repo.
3. Vercel detects the Vite settings from `vercel.json`. Click **Deploy**.
4. Every push to the default branch ships to production; PRs get previews.

**Option B — Vercel CLI**
```bash
npm i -g vercel
vercel          # first run links/creates the project (preview deploy)
vercel --prod   # production deploy
```

## Ruleset

The combat math follows `Massacre_Ruleset_v0.4.docx`. The same pure resolvers
(`src/game/combat.ts`) power both the live game and the headless design
simulator (`src/sim/designer.ts`), so the rules never diverge.
