// DOM overlay: stat cards, top control bar, the action bar (with the die),
// combat log, roll-log window, and the result banner. Pure presentation — the
// game feeds it state and registers callbacks.

import type { Unit } from "../game/unit";
import type { CharacterSheet } from "../game/sheet";
import type { RollEntry } from "../game/rolllog";
import type { SimSummary } from "../game/game";
import { DesignerPanel } from "./designer-ui";

export type Phase = "hero" | "enemy" | "won" | "lost";
export type Mode = "manual" | "sim" | "designer";

export interface UIState {
  mode: Mode;
  manualDice: boolean;
  simPaused: boolean;
  showRollLog: boolean;
  round: number;
  phase: Phase;
  hero: Unit;
  goblinsAlive: number;
  goblinsTotal: number;
  attacksLeft: number;
  canExtraHit: boolean;
  busy: boolean;
  inspected: Unit | null;
  log: string[];
  rolls: RollEntry[];
  dieValue: number;
  dieArmed: boolean; // a roll is awaited — die glows and is clickable
  simAmount: number;
  batchActive: boolean;
  batchTotal: number;
  batchDone: number;
  batchFast: boolean; // currently in the fast (headless) phase
  simSummary: SimSummary | null;
}

export interface UICallbacks {
  onExtraHit(): void;
  onEndTurn(): void;
  onNewGame(): void;
  onSetMode(mode: Mode): void;
  onToggleManualDice(): void;
  onToggleSimPause(): void;
  onToggleRollLog(): void;
  onRollDie(): void;
  onRunSim(amount: number): void;
}

export class UI {
  private root: HTMLElement;
  private cb: UICallbacks;
  private topbar: HTMLElement;
  private left: HTMLElement;
  private logEl: HTMLElement;
  private rollLogEl: HTMLElement;
  private bar: HTMLElement;
  private banner: HTMLElement;

  private gameModeBtn!: HTMLButtonElement;
  private simModeBtn!: HTMLButtonElement;
  private designerBtn!: HTMLButtonElement;
  private designerPanel!: DesignerPanel;
  private diceBtn!: HTMLButtonElement;
  private rollLogBtn!: HTMLButtonElement;
  private pauseBtn!: HTMLButtonElement;
  private die!: HTMLButtonElement;
  private extraHitBtn!: HTMLButtonElement;
  private endTurnBtn!: HTMLButtonElement;
  private statusEl!: HTMLElement;
  private simControls!: HTMLElement;
  private simInput!: HTMLInputElement;
  private runBtn!: HTMLButtonElement;
  private simPanel!: HTMLElement;
  private lastDie = 0;

  constructor(cb: UICallbacks) {
    this.cb = cb;
    this.root = document.getElementById("ui")!;

    this.topbar = el("div", "topbar");
    this.left = el("div", "panel panel-left");
    this.logEl = el("div", "panel panel-log");
    this.rollLogEl = el("div", "panel panel-rolllog");
    this.bar = el("div", "actionbar");
    this.banner = el("div", "banner hidden");

    this.simPanel = el("div", "panel panel-sim");

    this.root.append(this.topbar, this.left, this.logEl, this.rollLogEl, this.simPanel, this.bar, this.banner);
    this.designerPanel = new DesignerPanel(this.root);
    this.buildTopbar();
    this.buildBar();
    this.banner.addEventListener("click", () => cb.onNewGame());
  }

  private buildTopbar(): void {
    const title = el("div", "brand");
    title.textContent = "MASSACRE";

    this.gameModeBtn = button("Game", () => this.cb.onSetMode("manual"));
    this.simModeBtn = button("Simulation", () => this.cb.onSetMode("sim"));
    this.designerBtn = button("Designer", () => this.cb.onSetMode("designer"));
    this.diceBtn = button("Manual Dice", () => this.cb.onToggleManualDice());
    this.pauseBtn = button("Pause", () => this.cb.onToggleSimPause());
    this.rollLogBtn = button("Roll Log", () => this.cb.onToggleRollLog());
    const newGame = button("New Game", () => this.cb.onNewGame());

    const modeGroup = el("div", "group");
    modeGroup.append(this.gameModeBtn, this.simModeBtn, this.designerBtn);

    // Sim batch controls (shown only in Simulation mode).
    this.simControls = el("div", "sim-controls");
    const label = el("span", "sim-label");
    label.textContent = "Sims";
    this.simInput = document.createElement("input");
    this.simInput.type = "number";
    this.simInput.min = "1";
    this.simInput.className = "sim-amount";
    this.runBtn = button("Run", () => this.cb.onRunSim(Number(this.simInput.value) || 1));
    this.runBtn.classList.add("btn-primary");
    this.simControls.append(label, this.simInput, this.runBtn);

    this.topbar.append(title, modeGroup, this.simControls, this.diceBtn, this.pauseBtn, this.rollLogBtn, newGame);
  }

  private buildBar(): void {
    this.statusEl = el("div", "status");

    this.die = el("button", "die") as HTMLButtonElement;
    this.die.addEventListener("click", () => this.cb.onRollDie());

    this.extraHitBtn = button("Extra Hit ⚡1", () => this.cb.onExtraHit());
    this.endTurnBtn = button("End Turn", () => this.cb.onEndTurn());
    this.endTurnBtn.classList.add("btn-primary");

    this.bar.append(this.statusEl, this.die, this.extraHitBtn, this.endTurnBtn);
  }

  update(s: UIState): void {
    // Designer mode: show only the designer panel + top bar.
    const designerMode = s.mode === "designer";
    this.designerBtn.classList.toggle("active", designerMode);
    this.designerPanel.setVisible(designerMode);
    this.gameModeBtn.classList.toggle("active", s.mode === "manual");
    this.simModeBtn.classList.toggle("active", s.mode === "sim");
    for (const e of [this.left, this.logEl, this.bar]) e.style.display = designerMode ? "none" : "";
    if (designerMode) {
      this.rollLogEl.style.display = "none";
      this.simPanel.style.display = "none";
      this.banner.className = "banner hidden";
      this.diceBtn.style.display = "none";
      this.simControls.style.display = "none";
      this.pauseBtn.style.display = "none";
      return;
    }

    // Top bar toggles.
    this.diceBtn.classList.toggle("active", s.manualDice);
    this.diceBtn.style.display = s.mode === "manual" ? "" : "none";
    this.simControls.style.display = s.mode === "sim" ? "" : "none";
    this.pauseBtn.style.display = s.mode === "sim" ? "" : "none";
    this.pauseBtn.textContent = s.simPaused ? "Resume" : "Pause";
    this.pauseBtn.disabled = !s.batchActive;
    this.runBtn.disabled = s.batchActive;
    if (document.activeElement !== this.simInput) this.simInput.value = String(s.simAmount);
    this.rollLogBtn.classList.toggle("active", s.showRollLog);

    // Simulation results / progress panel.
    this.simPanel.style.display = s.mode === "sim" ? "" : "none";
    if (s.mode === "sim") this.renderSimPanel(s);

    // Left: hero + inspected.
    this.left.innerHTML = "";
    this.left.appendChild(this.statCard(s.hero, true));
    if (s.inspected && s.inspected !== s.hero && s.inspected.alive) {
      this.left.appendChild(this.statCard(s.inspected, false));
    }

    // Status line.
    const phaseLabel =
      s.phase === "hero"
        ? s.mode === "sim"
          ? "Hero (auto)"
          : "Your turn"
        : s.phase === "enemy"
          ? "Enemy turn"
          : s.phase === "won"
            ? "Victory"
            : "Defeat";
    this.statusEl.innerHTML =
      `<b>Round ${s.round}</b> · ${phaseLabel}` +
      `<span class="sep">Move</span>${s.hero.movementLeft}/${s.hero.sheet.movement}` +
      `<span class="sep">Power</span>${s.hero.power}/${s.hero.sheet.powerScore}` +
      `<span class="sep">Atk</span>${s.attacksLeft}` +
      `<span class="sep">Goblins</span>${s.goblinsAlive}/${s.goblinsTotal}`;

    // Die widget.
    this.die.textContent = s.dieValue ? dieFace(s.dieValue) : "⚀";
    this.die.classList.toggle("armed", s.dieArmed);
    this.die.disabled = !s.dieArmed;
    if (s.dieValue !== this.lastDie && s.dieValue) {
      this.die.classList.remove("pop");
      void this.die.offsetWidth; // restart animation
      this.die.classList.add("pop");
      this.lastDie = s.dieValue;
    }

    const heroActive = s.mode === "manual" && s.phase === "hero" && !s.busy && s.hero.alive && !s.dieArmed;
    this.extraHitBtn.disabled = !(heroActive && s.canExtraHit);
    this.endTurnBtn.disabled = !heroActive;
    this.extraHitBtn.style.display = s.mode === "manual" ? "" : "none";
    this.endTurnBtn.style.display = s.mode === "manual" ? "" : "none";

    // Combat log.
    this.logEl.innerHTML =
      `<div class="log-title">Combat Log</div>` +
      s.log
        .slice(-6)
        .map((l) => `<div class="log-line">${escapeHtml(l)}</div>`)
        .join("");

    // Roll log window.
    this.rollLogEl.style.display = s.showRollLog ? "" : "none";
    if (s.showRollLog) {
      this.rollLogEl.innerHTML =
        `<div class="log-title">Roll Log <span class="dim">(${s.rolls.length} rolls)</span></div>` +
        `<div class="rolls">` +
        s.rolls
          .slice(-14)
          .reverse()
          .map((r) => this.rollRow(r))
          .join("") +
        `</div>`;
    }

    // Banner (game mode only — sim auto-advances).
    if (s.mode === "manual" && (s.phase === "won" || s.phase === "lost")) {
      this.banner.className = "banner";
      this.banner.innerHTML =
        `<div class="banner-title">${s.phase === "won" ? "VICTORY" : "DEFEAT"}</div>` +
        `<div class="banner-sub">${
          s.phase === "won" ? "The barbarian stands alone." : "The horde overwhelms you."
        }</div>` +
        `<div class="banner-action">Click to play again</div>`;
    } else {
      this.banner.className = "banner hidden";
    }
  }

  private renderSimPanel(s: UIState): void {
    let html = `<div class="card-title">Simulation</div>`;

    if (s.batchActive) {
      const pct = s.batchTotal ? Math.round((s.batchDone / s.batchTotal) * 100) : 0;
      const phaseTxt = s.batchFast ? "Fast (headless)" : "Watching";
      html +=
        `<div class="sim-progress-row"><span>${phaseTxt}</span><span>${s.batchDone}/${s.batchTotal}</span></div>` +
        `<div class="bar"><div class="bar-fill" style="width:${pct}%"></div></div>`;
    } else if (s.simSummary) {
      html += `<div class="sim-progress-row dim"><span>Run complete</span><span>${s.simSummary.games} games</span></div>`;
    } else {
      html += `<div class="dim">Set an amount and press Run. Over ${10} runs fast, then the last 10 are watched.</div>`;
    }

    const sum = s.simSummary;
    if (sum) {
      const rows: [string, string][] = [
        ["Wins", `${sum.wins} (${Math.round(sum.winRate * 100)}%)`],
        ["Losses", `${sum.losses}`],
        ["Avg rounds", sum.avgRounds.toFixed(1)],
        ["Avg Life (win)", sum.avgHeroLifeWin.toFixed(1)],
        ["Avg kills", sum.avgKilled.toFixed(1)],
      ];
      html +=
        `<div class="card-grid sim-grid">` +
        rows.map(([k, v]) => `<span class="k">${k}</span><span class="v">${v}</span>`).join("") +
        `</div>`;
    }
    this.simPanel.innerHTML = html;
  }

  private rollRow(r: RollEntry): string {
    const natClass = r.nat === 6 ? "nat6" : r.nat === 1 ? "nat1" : "";
    const vs = r.vs !== null ? ` <span class="dim">vs ${r.vs}</span>` : "";
    const modTxt = r.mod ? `${r.die}+${r.mod}=${r.total}` : `${r.die}`;
    return (
      `<div class="roll ${natClass}">` +
      `<span class="r-die">${dieFace(r.die)}</span>` +
      `<span class="r-body"><b>${escapeHtml(r.actor)}</b> ${escapeHtml(r.label)} — ${modTxt}${vs} → <b>${escapeHtml(r.outcome)}</b></span>` +
      `<span class="r-round">R${r.round}</span>` +
      `</div>`
    );
  }

  private statCard(u: Unit, isHero: boolean): HTMLElement {
    const sh = u.sheet;
    const card = el("div", "card");
    const title = isHero ? `${sh.class ?? u.name}${sh.level ? ` — Lv ${sh.level}` : ""}` : u.name;
    card.classList.add(isHero ? "card-hero" : "card-enemy");

    const rows: [string, string][] = [
      ["Life", `${u.life}/${sh.life}`],
      ["Move", `${sh.movement}`],
      ["Defense", `${sh.defenseScore}`],
      ["Attack", `${sh.attackScore}`],
      ["Damage", isHero ? `+${sh.damageAdded}` : `${sh.damageAdded}`],
    ];
    if (isHero) {
      rows.push(["Power", `${u.power}/${sh.powerScore}`]);
      rows.push(["Regen", `${sh.regenerationScore}`]);
      if (sh.surroundedAt) rows.push(["Surrounded@", `${sh.surroundedAt}`]);
      rows.push(["Saves", `M${sh.saves.magic} P${sh.saves.poison} E${sh.saves.elements}`]);
    } else {
      if (sh.gangUp) rows.push(["Gang-Up", `${sh.gangUp}`]);
      if (sh.morale) rows.push(["Morale", `${sh.morale}`]);
      rows.push(["Status", capitalize(u.status)]);
    }

    card.innerHTML =
      `<div class="card-title">${escapeHtml(title)}</div>` +
      `<div class="card-grid">` +
      rows.map(([k, val]) => `<span class="k">${k}</span><span class="v">${escapeHtml(val)}</span>`).join("") +
      `</div>` +
      this.abilitiesHtml(sh);
    return card;
  }

  private abilitiesHtml(sh: CharacterSheet): string {
    if (!sh.specialAbilities.length) return "";
    return (
      `<div class="card-abil-title">Special Abilities</div>` +
      sh.specialAbilities
        .map(
          (a) =>
            `<div class="abil"><b>${escapeHtml(a.name)}</b>${
              a.powerCost ? ` <span class="cost">⚡${a.powerCost}</span>` : ""
            }<br><span class="abil-desc">${escapeHtml(a.description)}</span></div>`,
        )
        .join("")
    );
  }
}

function el(tag: string, className: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  return e;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", "btn") as HTMLButtonElement;
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

const DIE_FACES = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
function dieFace(n: number): string {
  return DIE_FACES[n - 1] ?? "⚀";
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
