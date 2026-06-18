// The map: a 2D grid of tiles. Sprint 1 keeps it simple — floor or wall — with
// a hand-authored cave. Later sprints can load this from JSON / a map editor.

export enum TileType {
  Floor = 0,
  Wall = 1,
}

export class TileMap {
  readonly width: number;
  readonly height: number;
  private readonly tiles: TileType[];

  constructor(width: number, height: number, tiles: TileType[]) {
    this.width = width;
    this.height = height;
    this.tiles = tiles;
  }

  inBounds(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.width && row < this.height;
  }

  get(col: number, row: number): TileType {
    if (!this.inBounds(col, row)) return TileType.Wall;
    return this.tiles[row * this.width + col];
  }

  isWalkable(col: number, row: number): boolean {
    return this.get(col, row) === TileType.Floor;
  }
}

/** Build a TileMap from a human-readable layout. '#' = wall, anything else = floor. */
export function mapFromLayout(layout: string[]): TileMap {
  const height = layout.length;
  const width = Math.max(...layout.map((r) => r.length));
  const tiles: TileType[] = [];
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const ch = layout[row][col] ?? "#";
      tiles.push(ch === "#" ? TileType.Wall : TileType.Floor);
    }
  }
  return new TileMap(width, height, tiles);
}

// A small hand-made cave. '#' walls, '.' floor.
const CAVE_LAYOUT = [
  "################",
  "#....#.........#",
  "#....#...####..#",
  "#............#.#",
  "#..####......#.#",
  "#.....#........#",
  "#.....#..###...#",
  "#........#.....#",
  "##.##....#..##.#",
  "#........#..#..#",
  "#..####.....#..#",
  "#.....#....##..#",
  "#.....#........#",
  "#...####...##..#",
  "#..............#",
  "################",
];

export function makeCaveMap(): TileMap {
  return mapFromLayout(CAVE_LAYOUT);
}

/** A guaranteed-walkable starting tile for the hero. */
export const CAVE_START: { col: number; row: number } = { col: 2, row: 1 };
