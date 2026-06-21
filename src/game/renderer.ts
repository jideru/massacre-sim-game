// All canvas drawing. Given the game's view state, paint a frame.

import { TILE_W, TILE_H, gridToScreen } from "../engine/iso";
import type { GridPoint } from "../engine/iso";
import { TileMap, TileType } from "./tilemap";
import type { Unit } from "./unit";

const WALL_HEIGHT = 22;

const COLORS = {
  floorTop: "#3a4150",
  floorEdge: "#2a2f3a",
  floorAlt: "#343b48",
  wallTop: "#5b6475",
  wallLeft: "#3f4655",
  wallRight: "#333a47",
  wallEdge: "#262b35",
  reach: "rgba(94, 160, 255, 0.16)",
  reachEdge: "rgba(94, 160, 255, 0.30)",
  hover: "rgba(230, 192, 116, 0.30)",
  hoverEdge: "#e6c074",
  attack: "rgba(214, 80, 80, 0.30)",
  attackEdge: "#d65050",
  pathDot: "rgba(94, 160, 255, 0.85)",
};

export interface Camera {
  x: number;
  y: number;
}

export interface RenderView {
  map: TileMap;
  units: Unit[];
  hero: Unit;
  cam: Camera;
  reachable: ReadonlySet<number> | null; // tileKeys hero can reach this turn
  hover: GridPoint | null;
  previewPath: GridPoint[] | null;
  attackable: ReadonlySet<number> | null; // tileKeys of enemies the hero can hit
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  computeCamera(map: TileMap, viewW: number, viewH: number): Camera {
    const center = gridToScreen((map.width - 1) / 2, (map.height - 1) / 2);
    return { x: viewW / 2 - center.x, y: viewH / 2 - center.y };
  }

  render(v: RenderView): void {
    const { map, cam } = v;

    // 1) Ground.
    for (let row = 0; row < map.height; row++) {
      for (let col = 0; col < map.width; col++) {
        if (map.get(col, row) === TileType.Floor) {
          const p = gridToScreen(col, row);
          this.drawFloor(p.x + cam.x, p.y + cam.y, (col + row) % 2 === 0);
        }
      }
    }

    // 2) Movement range tint.
    if (v.reachable) {
      for (const key of v.reachable) {
        const c = key % 10000;
        const r = (key - c) / 10000;
        const p = gridToScreen(c, r);
        this.drawTileTint(p.x + cam.x, p.y + cam.y, COLORS.reach, COLORS.reachEdge);
      }
    }

    // 3) Attackable enemies.
    if (v.attackable) {
      for (const key of v.attackable) {
        const c = key % 10000;
        const r = (key - c) / 10000;
        const p = gridToScreen(c, r);
        this.drawTileTint(p.x + cam.x, p.y + cam.y, COLORS.attack, COLORS.attackEdge);
      }
    }

    // 4) Path preview.
    if (v.previewPath && v.previewPath.length > 1) {
      for (let i = 1; i < v.previewPath.length; i++) {
        const p = gridToScreen(v.previewPath[i].col, v.previewPath[i].row);
        this.drawPathDot(p.x + cam.x, p.y + cam.y);
      }
    }

    // 5) Hover.
    if (v.hover && map.isWalkable(v.hover.col, v.hover.row)) {
      const p = gridToScreen(v.hover.col, v.hover.row);
      this.drawTileTint(p.x + cam.x, p.y + cam.y, COLORS.hover, COLORS.hoverEdge);
    }

    // 6) Tall things (walls + units) sorted back-to-front.
    type Drawable = { depth: number; draw: () => void };
    const drawables: Drawable[] = [];

    for (let row = 0; row < map.height; row++) {
      for (let col = 0; col < map.width; col++) {
        if (map.get(col, row) === TileType.Wall) {
          const p = gridToScreen(col, row);
          const sx = p.x + cam.x;
          const sy = p.y + cam.y;
          drawables.push({ depth: col + row, draw: () => this.drawWall(sx, sy) });
        }
      }
    }
    for (const u of v.units) {
      if (!u.alive) continue;
      const s = u.screen;
      const sx = s.x + cam.x;
      const sy = s.y + cam.y;
      drawables.push({ depth: u.depth + 0.5, draw: () => this.drawUnit(sx, sy, u) });
    }

    drawables.sort((a, b) => a.depth - b.depth);
    for (const d of drawables) d.draw();
  }

  private diamondPath(cx: number, cy: number): void {
    const ctx = this.ctx;
    const hw = TILE_W / 2;
    const hh = TILE_H / 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - hh);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx - hw, cy);
    ctx.closePath();
  }

  private drawFloor(cx: number, cy: number, alt: boolean): void {
    const ctx = this.ctx;
    this.diamondPath(cx, cy);
    ctx.fillStyle = alt ? COLORS.floorAlt : COLORS.floorTop;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.floorEdge;
    ctx.stroke();
  }

  private drawTileTint(cx: number, cy: number, fill: string, edge: string): void {
    const ctx = this.ctx;
    this.diamondPath(cx, cy);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = edge;
    ctx.stroke();
  }

  private drawPathDot(cx: number, cy: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.pathDot;
    ctx.fill();
  }

  private drawWall(cx: number, cy: number): void {
    const ctx = this.ctx;
    const hw = TILE_W / 2;
    const hh = TILE_H / 2;
    const h = WALL_HEIGHT;

    ctx.beginPath();
    ctx.moveTo(cx - hw, cy - h);
    ctx.lineTo(cx, cy - h + hh);
    ctx.lineTo(cx, cy + hh);
    ctx.lineTo(cx - hw, cy);
    ctx.closePath();
    ctx.fillStyle = COLORS.wallLeft;
    ctx.fill();
    ctx.strokeStyle = COLORS.wallEdge;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx, cy - h + hh);
    ctx.lineTo(cx + hw, cy - h);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.closePath();
    ctx.fillStyle = COLORS.wallRight;
    ctx.fill();
    ctx.stroke();

    this.diamondPath(cx, cy - h);
    ctx.fillStyle = COLORS.wallTop;
    ctx.fill();
    ctx.stroke();
  }

  private drawUnit(cx: number, cy: number, u: Unit): void {
    const ctx = this.ctx;
    const fleeing = u.faction === "enemy" && u.status === "fleeing";
    const body = fleeing ? "#c9b34a" : u.color;

    // Shadow.
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4, 13, 6.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fill();

    const baseY = cy + 2;
    const topY = cy - 24;

    ctx.beginPath();
    ctx.moveTo(cx - 8, baseY);
    ctx.quadraticCurveTo(cx - 10, topY + 9, cx - 4.5, topY + 7);
    ctx.lineTo(cx + 4.5, topY + 7);
    ctx.quadraticCurveTo(cx + 10, topY + 9, cx + 8, baseY);
    ctx.closePath();
    ctx.fillStyle = body;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, topY + 1, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.stroke();

    // Life pips above the head.
    this.drawLifePips(cx, topY - 12, u);

    // Fleeing marker.
    if (fleeing) {
      ctx.fillStyle = "#f4e7a1";
      ctx.font = "bold 11px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText("!", cx, topY - 18);
    }
  }

  private drawLifePips(cx: number, cy: number, u: Unit): void {
    const ctx = this.ctx;
    const max = Math.max(1, u.sheet.life);
    const pip = 5;
    const gap = 2;
    const totalW = max * pip + (max - 1) * gap;
    let x = cx - totalW / 2;
    for (let i = 0; i < max; i++) {
      ctx.beginPath();
      ctx.rect(x, cy, pip, pip);
      ctx.fillStyle = i < u.life ? "#d6534f" : "rgba(0,0,0,0.4)";
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(0,0,0,0.6)";
      ctx.stroke();
      x += pip + gap;
    }
  }
}

export function clearFrame(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = "#0d0f14";
  ctx.fillRect(0, 0, w, h);
}
