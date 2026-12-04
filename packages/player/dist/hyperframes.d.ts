import type { Player } from './player.js';
/** Draws the player at the HyperFrames composition's time from start (seconds) on. Returns a function that stops following. */
export declare function follow(player: Player, o?: { start?: number }): () => void;
