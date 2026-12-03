// The rules door: the only place the client learns a rule.
//
// Everything here is the `rules` crate, compiled to WebAssembly by rules/wasm/build.sh:
// the same code the server referees with. The functions are stateless and take and return
// plain data, so a position can be kept with nothing held in wasm memory.
//
// Playing a move doesn't analyse the position it leads to: `analyze` does that, for a position a
// page draws, which in a game is only ever the one shown. A move played gives back what it takes
// to take it back (`unplay`), so a page can step back through a game without replaying it.

import { initSync, rulesAnalyze, rulesFingerprint, rulesPlay, rulesSnap, rulesUnplay, rulesVersion } from "./wasm/rules_wasm.js";

export type Color = "B" | "W";
export interface Point { readonly x: number; readonly y: number }
export interface Stone { readonly x: number; readonly y: number; readonly c: Color }

export interface Position {
  readonly radius: number;
  readonly komi: number;
  readonly stones: readonly Stone[];
  readonly toMove: Color;
  /** Consecutive passes so far. Whether that ends the game is Rust's call: see `Step.finished`. */
  readonly passes: number;
}

export interface Edge {
  readonly a: Point;
  readonly b: Point;
  /** The stone across this edge, or -1 at the board's edge. */
  readonly across: number;
}

export interface Cell {
  /** The stone's Voronoi cell, clipped to the board. */
  readonly polygon: readonly Point[];
  readonly edges: readonly Edge[];
  readonly area: number;
}

export interface Analysis {
  readonly playable: boolean;
  /** One per stone, in position order. */
  readonly cells: readonly Cell[];
  /** Group id per stone. */
  readonly group: readonly number[];
  readonly settledGroups: readonly number[];
  /** Corners of the legal set, which the settled shape is built from. */
  readonly legalVertices: readonly Point[];
  /** Area held, before komi. */
  readonly score: { readonly B: number; readonly W: number };
  /** Komi applied; null on a tie. */
  readonly winner: Color | null;
  readonly margin: number;
  /** Edges the geometry could not classify. Zero on every sound position. */
  readonly unclassifiedEdges: number;
  /** No stone fits anywhere, so every point is settled. */
  readonly legalSetEmpty: boolean;
}

export type Move = { readonly kind: "place"; readonly x: number; readonly y: number } | { readonly kind: "pass" };
export type PlayedMove = Move & { readonly color: Color };

/** What it takes to take a move back: kept as `play` gave it, and given back to `unplay`. */
export interface Undo {
  readonly mover: Color;
  readonly passes: number;
  readonly placed: boolean;
  readonly taken: readonly { readonly index: number; readonly stone: Stone }[];
}

/** A move as it was played: what it was, what it took, and what it takes to take it back. */
export interface Played {
  readonly move: PlayedMove;
  /** Every stone the move took off: the opponent's first, then the mover's own. */
  readonly removed: readonly Stone[];
  readonly undo: Undo;
}

/** A move the rules played, and the position it led to. */
export interface Step extends Played {
  readonly after: Position;
  /** Whether the move ended the game. */
  readonly finished: boolean;
}

/** A position as a page draws it: analysed, with the move that led to it, if one did, to mark it and fade what it took. */
export interface Board {
  readonly position: Position;
  readonly analysis: Analysis;
  /** Null at a game's start, or a position set up rather than played to. */
  readonly last: Played | null;
}

/** `position` as a page draws it, `last` having led to it. */
export function boardOf(rules: Pick<Rules, "analyze">, position: Position, last: Played | null = null): Board {
  return { position, analysis: rules.analyze(position), last };
}

export type Refusal = "finished" | "invalid-position" | "illegal-placement";

export interface Rules {
  /** Which rules these are. The server runs the same version, and asks a page that doesn't to reload. */
  readonly version: string;
  analyze(position: Position): Analysis;
  /** The legal stone centre nearest `at`, or null when no stone fits anywhere. */
  snap(position: Position, at: Point): Point | null;
  play(position: Position, move: Move): Step | { readonly refused: Refusal };
  /** The position before the move `undo` came from, given the position it led to. */
  unplay(position: Position, undo: Undo): Position;
  /** A digest of the whole position, as 16 hex digits: the server sends its own with each move to compare. */
  fingerprint(position: Position): string;
}

export function emptyPosition(radius: number, komi: number): Position {
  return { radius, komi, stones: [], toMove: "B", passes: 0 };
}

interface PlayIo {
  refused?: Refusal;
  after?: Position;
  finished: boolean;
  removed: Stone[];
  undo?: Undo;
}

function analysisFrom(io: Analysis & { winner?: Color | null }): Analysis {
  return { ...io, winner: io.winner ?? null };
}

/** Instantiates the wasm from its bytes. Synchronous, so it works the same in bun and the browser. */
export function loadRules(wasm: BufferSource): Rules {
  initSync({ module: wasm });
  return {
    version: rulesVersion(),
    analyze: (position) => analysisFrom(rulesAnalyze(position)),
    snap: (position, at) => rulesSnap(position, at.x, at.y) ?? null,
    play: (position, move) => {
      const io = rulesPlay(position, move) as PlayIo;
      if (io.refused !== undefined) return { refused: io.refused };
      if (io.after === undefined || io.undo === undefined) throw new Error("rulesPlay returned neither a result nor a refusal");
      return {
        after: io.after,
        move: { ...move, color: position.toMove },
        finished: io.finished,
        removed: io.removed,
        undo: io.undo,
      };
    },
    unplay: (position, undo) => rulesUnplay(position, undo),
    fingerprint: (position) => rulesFingerprint(position),
  };
}

export function isStep(result: Step | { readonly refused: Refusal }): result is Step {
  return !("refused" in result);
}

/** Whether passing in `position` would end the game, as the rules say. */
export function passWouldEnd(rules: Pick<Rules, "play">, position: Position): boolean {
  const step = rules.play(position, { kind: "pass" });
  return isStep(step) && step.finished;
}

/**
 * The share of the board `side` must hold to win, komi counted. Black wins by holding more than
 * White's share plus the komi (rules/spec/FORMAL.md, rule 7), and once a stone is down the two
 * shares make the whole board, so it's half the board, moved by half the komi. Holding exactly this
 * much is a tie.
 */
export function shareToWin(side: Color, komi: number): number {
  return (1 + (side === "B" ? komi : -komi)) / 2;
}

/**
 * Whether the rules counted this placement as a pass: its stone was the only one taken as it landed,
 * leaving the board as it was (rules/spec/FORMAL.md, rule 6). Read off Rust's own count, since any
 * other placement resets it to zero; the client does not decide this.
 */
export function countedAsPass(step: Step): boolean {
  return step.move.kind === "place" && step.after.passes > 0;
}
