import { Game } from "./game/game";

const canvas = document.getElementById("game") as HTMLCanvasElement | null;
if (!canvas) {
  throw new Error("Missing #game canvas");
}

const game = new Game(canvas);
game.start();

// Debug handle (used for automated verification; harmless in dev).
(window as typeof window & { game?: Game }).game = game;
