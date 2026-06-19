// DOM overlay: stat cards, top control bar, the action bar (with the die),
// combat log, roll-log window, and the result banner. Pure presentation — the
// game feeds it state and registers callbacks.

import type { Unit } from "../game/unit";
import type { CharacterSheet } from "../game/sheet";
import type { RollEntry } from "../game/rolllog";

export type Phase = "hero" | "enemy" | "won" | "lost";
export type Mode = "manual" | "sim";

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
  private diceBtn!: HTMLButtonElement;
  private rollLogBtn!: HTMLButtonElement;
  private pauseBtn!: HTMLButtonElement;
  private die!: HTMLButtonElement;
  private extraHitBtn!: HTMLButtonElement;
  private endTurnBtn!: HTMLButtonElement;
  private statusEl!: HTMLElement;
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

    this.root.append(this.topbar, this.left, this.logEl, this.rollLogEl, this.bar, this.banner);
    this.buildTopbar();
    this.buildBar();
    this.banner.addEventListener("click", () => cb.onNewGame());
  }

  private buildTopbar(): void {
    const title = el("div", "brand");
    title.textContent = "MASSACRE";

    this.gameModeBtn = button("Game", () => this.cb.onSetMode("manual"));
    this.simModeBtn = button("Simulation", () => this.cb.onSetMode("sim"));
    this.diceBtn = button("Manual Dice", () => this.cb.onToggleManualDice());
    this.pauseBtn = button("Pause", () => this.cb.onToggleSimPause());
    this.rollLogBtn = button("Roll Log", () => this.cb.onToggleRollLog());
    const newGame = button("New Game", () => this.cb.onNewGame());

    const modeGroup = el("div", "group");
    modeGroup.append(this.gameModeBtn, this.simModeBtn);

    this.topbar.append(title, modeGroup, this.diceBtn, this.pauseBtn, this.rollLogBtn, newGame);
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
    // Top bar toggles.
    this.gameModeBtn.classList.toggle("active", s.mode === "manual");
    this.simModeBtn.classList.toggle("active", s.mode === "sim");
    this.diceBtn.classList.toggle("active", s.manualDice);
    this.diceBtn.style.display = s.mode === "manual" ? "" : "none";
    this.pauseBtn.style.display = s.mode === "sim" ? "" : "none";
    this.pauseBtn.textContent = s.simPaused ? "Resume" : "Pause";
    this.rollLogBtn.classList.toggle("active", s.showRollLog);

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

    // Banner.
    if (s.phase === "won" || s.phase === "lost") {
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
