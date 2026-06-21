// The Monster Design Simulator panel: a form to configure a monster + encounter,
// an Evaluate action (monster win % per room), and an Auto-Design action (solve
// one stat for a target win %). Runs the headless engine in src/sim/designer.ts.

import { evaluate, autoDesign, makeBarbarian } from "../sim/designer";
import type { Combatant, Room, SolveKey } from "../sim/designer";

interface Field {
  key: string;
  label: string;
  def: number;
}

const MONSTER_FIELDS: Field[] = [
  { key: "movement", label: "Movement", def: 4 },
  { key: "defense", label: "Defense", def: 2 },
  { key: "attack", label: "Attack", def: 6 },
  { key: "damageAdded", label: "Damage", def: 1 },
  { key: "life", label: "Life", def: 1 },
  { key: "morale", label: "Morale", def: 5 },
  { key: "regainWits", label: "Regain Wits", def: 3 },
];

const ABILITY_FIELDS: Field[] = [
  { key: "gangUp", label: "Gang-Up", def: 1 },
  { key: "multiAttack", label: "Multi-Attack", def: 0 },
  { key: "ranged", label: "Ranged", def: 0 },
  { key: "regenLife", label: "Regen Life", def: 0 },
];

interface Preset {
  name: string;
  frenzy?: boolean;
  stats: Record<string, number>;
}

const PRESETS: Record<string, Preset> = {
  Goblin: { name: "Goblin", stats: { movement: 4, defense: 2, attack: 6, damageAdded: 1, life: 1, morale: 5, regainWits: 3, gangUp: 1 } },
  "Ogre Brute": { name: "Ogre Brute", stats: { movement: 3, defense: 3, attack: 7, damageAdded: 2, life: 3, morale: 3, regainWits: 4, gangUp: 3 } },
  Archer: { name: "Goblin Archer", stats: { movement: 4, defense: 2, attack: 6, damageAdded: 1, life: 1, morale: 5, regainWits: 3, gangUp: 0, ranged: 4 } },
  Frenzied: { name: "Bloodcrazed Goblin", frenzy: true, stats: { movement: 4, defense: 2, attack: 6, damageAdded: 1, life: 1, morale: 5, regainWits: 3, gangUp: 1 } },
};

export class DesignerPanel {
  private root: HTMLElement;
  private inputs = new Map<string, HTMLInputElement>();
  private nameInput!: HTMLInputElement;
  private frenzy!: HTMLInputElement;
  private countInput!: HTMLInputElement;
  private trialsInput!: HTMLInputElement;
  private solveSel!: HTMLSelectElement;
  private valuesInput!: HTMLInputElement;
  private targetInput!: HTMLInputElement;
  private roomSel!: HTMLSelectElement;
  private evalOut!: HTMLElement;
  private autoOut!: HTMLElement;

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.className = "designer hidden";
    parent.appendChild(this.root);
    this.build();
    this.applyPreset("Goblin");
  }

  setVisible(v: boolean): void {
    this.root.classList.toggle("hidden", !v);
  }

  private build(): void {
    const h = (txt: string) => {
      const e = document.createElement("div");
      e.className = "d-h";
      e.textContent = txt;
      return e;
    };

    const title = document.createElement("div");
    title.className = "d-title";
    title.textContent = "Monster Design Simulator";

    // Presets.
    const presetRow = document.createElement("div");
    presetRow.className = "d-presets";
    for (const name of Object.keys(PRESETS)) {
      const b = btn(name, () => this.applyPreset(name));
      presetRow.appendChild(b);
    }

    // Monster name.
    const nameRow = document.createElement("div");
    nameRow.className = "d-field d-name";
    const nlabel = document.createElement("span");
    nlabel.textContent = "Name";
    this.nameInput = document.createElement("input");
    this.nameInput.type = "text";
    nameRow.append(nlabel, this.nameInput);

    // Stat + ability grids.
    const statGrid = this.numberGrid(MONSTER_FIELDS);
    const abilGrid = this.numberGrid(ABILITY_FIELDS);
    const frenzyRow = document.createElement("label");
    frenzyRow.className = "d-check";
    this.frenzy = document.createElement("input");
    this.frenzy.type = "checkbox";
    frenzyRow.append(this.frenzy, document.createTextNode(" Frenzy (+1 atk/dmg once half are dead)"));

    // Encounter.
    this.countInput = labeledNumber("Count", 10);
    this.trialsInput = labeledNumber("Trials", 1000);
    const encRow = document.createElement("div");
    encRow.className = "d-row";
    encRow.append(this.countInput.parentElement!, this.trialsInput.parentElement!);

    const evalBtn = btn("Evaluate", () => this.runEvaluate());
    evalBtn.classList.add("btn-primary");
    this.evalOut = document.createElement("div");
    this.evalOut.className = "d-out";

    // Auto-design.
    this.solveSel = select([
      "count", "movement", "defense", "attack", "damageAdded", "life", "morale",
      "gangUp", "multiAttack", "ranged", "regenLife",
    ]);
    this.valuesInput = document.createElement("input");
    this.valuesInput.type = "text";
    this.valuesInput.value = "3,4,5,6,8";
    this.valuesInput.className = "d-values";
    this.targetInput = labeledNumber("Target %", 25);
    this.roomSel = select(["open", "walled"]);
    const autoBtn = btn("Auto-Design", () => this.runAuto());
    autoBtn.classList.add("btn-primary");
    this.autoOut = document.createElement("div");
    this.autoOut.className = "d-out";

    const autoRow1 = document.createElement("div");
    autoRow1.className = "d-row";
    autoRow1.append(
      field("Solve for", this.solveSel),
      field("Values", this.valuesInput),
      this.targetInput.parentElement!,
      field("Room", this.roomSel),
    );

    this.root.append(
      title,
      h("Presets"),
      presetRow,
      h("Monster"),
      nameRow,
      statGrid,
      h("Abilities"),
      abilGrid,
      frenzyRow,
      h("Encounter"),
      encRow,
      evalBtn,
      this.evalOut,
      h("Auto-Design — solve one stat for a target monster-win %"),
      autoRow1,
      autoBtn,
      this.autoOut,
    );
  }

  private numberGrid(fields: Field[]): HTMLElement {
    const grid = document.createElement("div");
    grid.className = "d-grid";
    for (const f of fields) {
      const wrap = document.createElement("label");
      wrap.className = "d-field";
      const span = document.createElement("span");
      span.textContent = f.label;
      const input = document.createElement("input");
      input.type = "number";
      input.value = String(f.def);
      this.inputs.set(f.key, input);
      wrap.append(span, input);
      grid.appendChild(wrap);
    }
    return grid;
  }

  private applyPreset(name: string): void {
    const p = PRESETS[name];
    this.nameInput.value = p.name;
    for (const f of [...MONSTER_FIELDS, ...ABILITY_FIELDS]) {
      const input = this.inputs.get(f.key)!;
      const isAbility = ABILITY_FIELDS.includes(f);
      input.value = String(p.stats[f.key] ?? (isAbility ? 0 : f.def));
    }
    this.frenzy.checked = !!p.frenzy;
  }

  private readSpec(): Combatant {
    const num = (k: string) => Number(this.inputs.get(k)!.value) || 0;
    const abilities: Combatant["abilities"] = {};
    if (num("gangUp") > 0) abilities.gangUp = num("gangUp");
    if (num("multiAttack") > 0) abilities.multiAttack = num("multiAttack");
    if (num("ranged") > 0) abilities.ranged = num("ranged");
    if (num("regenLife") > 0) abilities.regenLife = num("regenLife");
    if (this.frenzy.checked) abilities.frenzy = true;
    return {
      name: this.nameInput.value || "Monster",
      movement: num("movement"),
      defense: num("defense"),
      attack: num("attack"),
      damageAdded: num("damageAdded"),
      life: num("life"),
      power: 0,
      regen: 0,
      morale: num("morale"),
      regainWits: num("regainWits"),
      abilities,
    };
  }

  private runEvaluate(): void {
    const spec = this.readSpec();
    const count = Number(this.countInput.value) || 1;
    const trials = Math.max(50, Number(this.trialsInput.value) || 1000);
    this.evalOut.innerHTML = `<div class="d-running">Running ${trials} × 2 fights…</div>`;
    defer(() => {
      const res = evaluate(spec, count, makeBarbarian(), trials, ["open", "walled"]);
      this.evalOut.innerHTML =
        `<div class="d-resline">${esc(spec.name)} ×${count} vs Barbarian — monster win %</div>` +
        (["open", "walled"] as Room[]).map((room) => this.resultBar(room, res[room].monsterWin, res[room].heroWin, res[room].timeout)).join("");
    });
  }

  private resultBar(room: string, monsterWin: number, heroWin: number, timeout: number): string {
    return (
      `<div class="d-bar-row">` +
      `<span class="d-room">${room}</span>` +
      `<div class="d-bar"><div class="d-bar-fill" style="width:${monsterWin}%"></div></div>` +
      `<span class="d-pct">${monsterWin}%</span>` +
      `<span class="d-sub">hero ${heroWin}%${timeout ? ` · timeout ${timeout}%` : ""}</span>` +
      `</div>`
    );
  }

  private runAuto(): void {
    const spec = this.readSpec();
    const count = Number(this.countInput.value) || 1;
    const trials = Math.max(50, Number(this.trialsInput.value) || 1000);
    const solveFor = this.solveSel.value as SolveKey;
    const target = Number(this.targetInput.value) || 0;
    const room = this.roomSel.value as Room;
    const values = this.valuesInput.value
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
    if (!values.length) {
      this.autoOut.innerHTML = `<div class="d-running">Enter comma-separated values (e.g. 1,2,3,4).</div>`;
      return;
    }
    this.autoOut.innerHTML = `<div class="d-running">Solving ${solveFor} over ${values.length} values…</div>`;
    defer(() => {
      const res = autoDesign(target, solveFor, values, spec, count, makeBarbarian(), room, trials);
      const rows = res.all
        .map((r) => {
          const isBest = r.value === res.bestValue;
          return `<div class="d-bar-row${isBest ? " best" : ""}"><span class="d-room">${solveFor}=${r.value}</span><div class="d-bar"><div class="d-bar-fill" style="width:${r.monsterWin}%"></div></div><span class="d-pct">${r.monsterWin}%</span></div>`;
        })
        .join("");
      this.autoOut.innerHTML =
        `<div class="d-resline">${esc(spec.name)} (${room}) — closest to ${target}%: <b>${solveFor}=${res.bestValue}</b> → ${res.achieved}%</div>` +
        rows;
    });
  }
}

function defer(fn: () => void): void {
  setTimeout(fn, 20);
}

function btn(label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = "btn";
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}

function select(options: string[]): HTMLSelectElement {
  const s = document.createElement("select");
  s.className = "d-select";
  for (const o of options) {
    const opt = document.createElement("option");
    opt.value = o;
    opt.textContent = o;
    s.appendChild(opt);
  }
  return s;
}

function labeledNumber(label: string, def: number): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "number";
  input.value = String(def);
  field(label, input);
  return input;
}

function field(label: string, control: HTMLElement): HTMLElement {
  const wrap = document.createElement("label");
  wrap.className = "d-field";
  const span = document.createElement("span");
  span.textContent = label;
  wrap.append(span, control);
  return wrap;
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}
