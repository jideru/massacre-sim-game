// Wires everything together: canvas, input, the game loop.

import { screenToTile } from "../engine/iso";
import type { GridPoint } from "../engine/iso";
import { makeCaveMap, CAVE_START } from "./tilemap";
import type { TileMap } from "./tilemap";
import { Character } from "./character";
import { findPath } from "./pathfinding";
import { Renderer, clearFrame, applyHud } from "./renderer";
import type { Camera } from "./renderer";

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private hud: HTMLElement;
  private renderer: Renderer;

  private map: TileMap;
  private hero: Character;

  private cam: Camera = { x: 0, y: 0 };
  private hover: GridPoint | null = null;
  private previewPath: GridPoint[] | null = null;

  private viewW = 0;
  private viewH = 0;
  private dpr = 1;
  private lastTime = 0;

  constructor(canvas: HTMLCanvasElement, hud: HTMLElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");
    this.ctx = ctx;
    this.hud = hud;
    this.renderer = new Renderer(ctx);

    this.map = makeCaveMap();
    this.hero = new Character(CAVE_START.col, CAVE_START.row, {
      name: "Hero",
      color: "#5ea0ff",
      tilesPerSecond: 5,
    });

    this.resize();
    window.addEventListener("resize", () => this.resize());
    canvas.addEventListener("mousemove", (e) => this.onMouseMove(e));
    canvas.addEventListener("mouseleave", () => (this.hover = null));
    canvas.addEventListener("click", (e) => this.onClick(e));
  }

  start(): void {
    this.lastTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  /** Inspection hook for verification/debugging. */
  debugState(): {
    hero: GridPoint;
    hover: GridPoint | null;
    cam: Camera;
    walkableAtHover: boolean | null;
  } {
    return {
      hero: { col: this.hero.col, row: this.hero.row },
      hover: this.hover,
      cam: { ...this.cam },
      walkableAtHover: this.hover ? this.map.isWalkable(this.hover.col, this.hover.row) : null,
    };
  }

  /** Test helper: advance the simulation by dt seconds without rAF. */
  debugTick(dt: number): { col: number; row: number; moving: boolean } {
    this.hero.update(dt);
    return { col: this.hero.col, row: this.hero.row, moving: this.hero.isMoving() };
  }

  /** Test helper: order the hero to a tile by grid coords. */
  debugMoveTo(col: number, row: number): boolean {
    if (!this.map.isWalkable(col, row)) return false;
    const path = findPath(this.map, { col: this.hero.col, row: this.hero.row }, { col, row });
    if (path && path.length > 1) {
      this.hero.setPath(path.slice(1));
      return true;
    }
    return false;
  }

  private resize(): void {
    this.dpr = window.devicePixelRatio || 1;
    this.viewW = window.innerWidth;
    this.viewH = window.innerHeight;
    this.canvas.width = Math.floor(this.viewW * this.dpr);
    this.canvas.height = Math.floor(this.viewH * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.cam = this.renderer.computeCamera(this.map, this.viewW, this.viewH);
  }

  /** Convert a mouse event to the tile under the cursor. */
  private tileAt(e: MouseEvent): GridPoint {
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left - this.cam.x;
    const my = e.clientY - rect.top - this.cam.y;
    return screenToTile(mx, my);
  }

  private onMouseMove(e: MouseEvent): void {
    this.hover = this.tileAt(e);
    this.updatePreview();
  }

  private onClick(e: MouseEvent): void {
    const tile = this.tileAt(e);
    if (!this.map.isWalkable(tile.col, tile.row)) return;
    const path = findPath(this.map, { col: this.hero.col, row: this.hero.row }, tile);
    if (path && path.length > 1) {
      // Drop the start tile; the hero is already standing there.
      this.hero.setPath(path.slice(1));
    }
  }

  private updatePreview(): void {
    if (this.hover && this.map.isWalkable(this.hover.col, this.hover.row)) {
      this.previewPath = findPath(
        this.map,
        { col: this.hero.col, row: this.hero.row },
        this.hover,
      );
    } else {
      this.previewPath = null;
    }
  }

  private loop(t: number): void {
    const dt = Math.min((t - this.lastTime) / 1000, 0.05);
    this.lastTime = t;

    this.hero.update(dt);
    if (this.hero.isMoving()) this.updatePreview();

    clearFrame(this.ctx, this.viewW, this.viewH);
    this.renderer.render(this.map, this.hero, this.cam, this.hover, this.previewPath);
    applyHud(this.hud, this.hover, this.hero);

    requestAnimationFrame((next) => this.loop(next));
  }
}
