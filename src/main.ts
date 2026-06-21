import { Game } from "./game/game";
import * as designer from "./sim/designer";
import { setSeed } from "./game/rng";

const canvas = document.getElementById("game") as HTMLCanvasElement | null;
if (!canvas) {
  throw new Error("Missing #game canvas");
}

const game = new Game(canvas);
game.start();

// Debug handles (used for automated verification; harmless in dev).
(window as typeof window & { game?: Game }).game = game;
(window as typeof window & { designer?: unknown }).designer = { ...designer, setSeed };
