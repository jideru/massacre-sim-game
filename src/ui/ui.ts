// DOM overlay: stat cards, the action bar, combat log, and the result banner.
// Pure presentation — the game feeds it state and registers callbacks.

import type { Unit } from "../game/unit";
import type { CharacterSheet } from "../game/sheet";

export type Phase = "hero" | "enemy" | "won" | "lost";

export interface UIState {
  round: number;
  phase: Phase;
  hero: Unit;
  goblinsAlive: number;
  goblinsTotal: number;
  attacksLeft: number;
  canExtraHit: boolean;
  busy: boolean; // animation in progress -> disable buttons
  inspected: Unit | null;
  log: string[];
}

export interface UICallbacks {
  onExtraHit(): void;
  onEndTurn(): void;
  onNewGame(): void;
}

export class UI {
  private root: HTMLElement;
  private left: HTMLElement;
  private bar: HTMLElement;
  private logEl: HTMLElement;
  private banner: HTMLElement;
  private extraHitBtn!: HTMLButtonElement;
  private endTurnBtn!: HTMLButtonElement;

  constructor(cb: UICallbacks) {
    this.root = document.getElementById("ui")!;

    this.left = el("div", "panel panel-left");
    this.logEl = el("div", "panel panel-log");
    this.bar = el("div", "actionbar");
    this.banner = el("div", "banner hidden");

    this.root.append(this.left, this.logEl, this.bar, this.banner);
    this.buildBar(cb);
    this.banner.addEventListener("click", () => cb.onNewGame());
  }

  private buildBar(cb: UICallbacks): void {
    this.extraHitBtn = el("button", "btn") as HTMLButtonElement;
    this.extraHitBtn.textContent = "Extra Hit ⚡1";
    this.extraHitBtn.addEventListener("click", () => cb.onExtraHit());

    this.endTurnBtn = el("button", "btn btn-primary") as HTMLButtonElement;
    this.endTurnBtn.textContent = "End Turn";
    this.endTurnBtn.addEventListener("click", () => cb.onEndTurn());

    this.bar.append(this.extraHitBtn, this.endTurnBtn);
  }

  update(s: UIState): void {
    // Left: hero + inspected.
    this.left.innerHTML = "";
    this.left.appendChild(this.statCard(s.hero, true));
    if (s.inspected && s.inspected !== s.hero && s.inspected.alive) {
      this.left.appendChild(this.statCard(s.inspected, false));
    }

    // Action bar status line.
    let status = this.bar.querySelector(".status") as HTMLElement | null;
    if (!status) {
      status = el("div", "status");
      this.bar.prepend(status);
    }
    const phaseLabel =
      s.phase === "hero" ? "Your turn" : s.phase === "enemy" ? "Enemy turn…" : "";
    status.innerHTML =
      `<b>Round ${s.round}</b> · ${phaseLabel}` +
      `<span class="sep">Move</span>${s.hero.movementLeft}/${s.hero.sheet.movement}` +
      `<span class="sep">Power</span>${s.hero.power}/${s.hero.sheet.powerScore}` +
      `<span class="sep">Attacks</span>${s.attacksLeft}` +
      `<span class="sep">Goblins</span>${s.goblinsAlive}/${s.goblinsTotal}`;

    const heroActive = s.phase === "hero" && !s.busy && s.hero.alive;
    this.extraHitBtn.disabled = !(heroActive && s.canExtraHit);
    this.endTurnBtn.disabled = !heroActive;

    // Log.
    this.logEl.innerHTML =
      `<div class="log-title">Combat Log</div>` +
      s.log
        .slice(-9)
        .map((l) => `<div class="log-line">${escapeHtml(l)}</div>`)
        .join("");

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

  private statCard(u: Unit, isHero: boolean): HTMLElement {
    const sh = u.sheet;
    const card = el("div", "card");
    const title = isHero
      ? `${sh.class ?? u.name}${sh.level ? ` — Lv ${sh.level}` : ""}`
      : u.name;
    const accent = isHero ? "card-hero" : "card-enemy";
    card.classList.add(accent);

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
      rows
        .map(([k, val]) => `<span class="k">${k}</span><span class="v">${escapeHtml(val)}</span>`)
        .join("") +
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

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
