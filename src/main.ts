import { Game } from "./game/game";

const canvas = document.getElementById("game") as HTMLCanvasElement | null;
const hud = document.getElementById("hud") as HTMLElement | null;

if (!canvas || !hud) {
  throw new Error("Missing #game canvas or #hud element");
}

const game = new Game(canvas, hud);
game.start();

// Debug handle (used for automated verification; harmless in dev).
(window as typeof window & { game?: Game }).game = game;
