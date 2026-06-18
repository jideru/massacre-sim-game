// Isometric coordinate math.
//
// The world is a grid of square tiles (each tile = 5ft in game terms). We draw
// them as 2:1 diamonds. A tile at grid (col, row) maps to a point in screen
// space that is the CENTER of its diamond. Camera offset is applied separately
// by the renderer.

export const TILE_W = 64; // full diamond width in px
export const TILE_H = 32; // full diamond height in px

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface GridPoint {
  col: number;
  row: number;
}

/** Grid (col,row) -> screen-space center of the tile diamond (no camera). */
export function gridToScreen(col: number, row: number): ScreenPoint {
  return {
    x: (col - row) * (TILE_W / 2),
    y: (col + row) * (TILE_H / 2),
  };
}

/** Screen-space point -> continuous grid coordinates (no camera applied). */
export function screenToGrid(x: number, y: number): GridPoint {
  const halfW = TILE_W / 2;
  const halfH = TILE_H / 2;
  return {
    col: (x / halfW + y / halfH) / 2,
    row: (y / halfH - x / halfW) / 2,
  };
}

/** Which tile contains a given screen-space point. Diamonds tile the plane as
 *  unit squares in grid space, so the containing tile is the rounded coord. */
export function screenToTile(x: number, y: number): GridPoint {
  const g = screenToGrid(x, y);
  return { col: Math.round(g.col), row: Math.round(g.row) };
}
