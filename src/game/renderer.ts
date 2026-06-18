// All canvas drawing lives here. Pure-ish: given game state, paint a frame.

import { TILE_W, TILE_H, gridToScreen } from "../engine/iso";
import type { GridPoint, ScreenPoint } from "../engine/iso";
import { TileMap, TileType } from "./tilemap";
import type { Character } from "./character";

const WALL_HEIGHT = 22;

const COLORS = {
  floorTop: "#3a4150",
  floorEdge: "#2a2f3a",
  floorAlt: "#343b48",
  wallTop: "#5b6475",
  wallLeft: "#3f4655",
  wallRight: "#333a47",
  wallEdge: "#262b35",
  hover: "rgba(230, 192, 116, 0.35)",
  hoverEdge: "#e6c074",
  pathDot: "rgba(94, 160, 255, 0.85)",
  goalRing: "#5ea0ff",
};

export interface Camera {
  x: number;
  y: number;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  /** Center the map within the given viewport. */
  computeCamera(map: TileMap, viewW: number, viewH: number): Camera {
    const center = gridToScreen((map.width - 1) / 2, (map.height - 1) / 2);
    return {
      x: viewW / 2 - center.x,
      y: viewH / 2 - center.y,
    };
  }

  render(
    map: TileMap,
    hero: Character,
    cam: Camera,
    hover: GridPoint | null,
    path: GridPoint[] | null,
  ): void {
    // 1) Ground: floor diamonds.
    for (let row = 0; row < map.height; row++) {
      for (let col = 0; col < map.width; col++) {
        if (map.get(col, row) === TileType.Floor) {
          const p = gridToScreen(col, row);
          this.drawFloor(p.x + cam.x, p.y + cam.y, (col + row) % 2 === 0);
        }
      }
    }

    // 2) Path preview + hover, on the ground.
    if (path && path.length > 1) {
      for (let i = 1; i < path.length; i++) {
        const p = gridToScreen(path[i].col, path[i].row);
        this.drawPathDot(p.x + cam.x, p.y + cam.y, i === path.length - 1);
      }
    }
    if (hover && map.isWalkable(hover.col, hover.row)) {
      const p = gridToScreen(hover.col, hover.row);
      this.drawHover(p.x + cam.x, p.y + cam.y);
    }

    // 3) Tall things (walls + hero) sorted back-to-front by depth.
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

    const hs = hero.screen;
    drawables.push({
      depth: hero.depth + 0.5,
      draw: () => this.drawCharacter(hs.x + cam.x, hs.y + cam.y, hero.color),
    });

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

  private drawHover(cx: number, cy: number): void {
    const ctx = this.ctx;
    this.diamondPath(cx, cy);
    ctx.fillStyle = COLORS.hover;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.hoverEdge;
    ctx.stroke();
  }

  private drawPathDot(cx: number, cy: number, isGoal: boolean): void {
    const ctx = this.ctx;
    if (isGoal) {
      this.diamondPath(cx, cy);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.goalRing;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, isGoal ? 5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.pathDot;
    ctx.fill();
  }

  private drawWall(cx: number, cy: number): void {
    const ctx = this.ctx;
    const hw = TILE_W / 2;
    const hh = TILE_H / 2;
    const h = WALL_HEIGHT;

    // Left face.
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

    // Right face.
    ctx.beginPath();
    ctx.moveTo(cx, cy - h + hh);
    ctx.lineTo(cx + hw, cy - h);
    ctx.lineTo(cx + hw, cy);
    ctx.lineTo(cx, cy + hh);
    ctx.closePath();
    ctx.fillStyle = COLORS.wallRight;
    ctx.fill();
    ctx.stroke();

    // Top face.
    this.diamondPath(cx, cy - h);
    ctx.fillStyle = COLORS.wallTop;
    ctx.fill();
    ctx.stroke();
  }

  private drawCharacter(cx: number, cy: number, color: string): void {
    const ctx = this.ctx;

    // Shadow on the ground.
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4, 14, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fill();

    // Body: a simple pawn (rounded base + head).
    const baseY = cy + 2;
    const topY = cy - 26;

    ctx.beginPath();
    ctx.moveTo(cx - 9, baseY);
    ctx.quadraticCurveTo(cx - 11, topY + 10, cx - 5, topY + 8);
    ctx.lineTo(cx + 5, topY + 8);
    ctx.quadraticCurveTo(cx + 11, topY + 10, cx + 9, baseY);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.stroke();

    // Head.
    ctx.beginPath();
    ctx.arc(cx, topY + 2, 7, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();

    // Highlight.
    ctx.beginPath();
    ctx.arc(cx - 2, topY, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.fill();
  }
}

export function clearFrame(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = "#0d0f14";
  ctx.fillRect(0, 0, w, h);
}

export function applyHud(
  el: HTMLElement,
  hover: GridPoint | null,
  hero: Character,
): void {
  const hoverText = hover ? `(${hover.col}, ${hover.row})` : "—";
  el.innerHTML =
    `<span class="title">MASSACRE</span>  ·  Sprint 1\n` +
    `Click a floor tile to move.\n` +
    `Hero: (${hero.col}, ${hero.row})   Tile: ${hoverText}`;
}

// Re-export so the game module has one import surface.
export type { ScreenPoint };
