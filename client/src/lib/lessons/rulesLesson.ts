// The rules, as five boards, each one idea of rules/spec/FORMAL.md shown on a board and checked by
// the rules: land goes to the nearest stone (rule 3); stones on one unbroken patch of land are a
// group (rule 3); a group lives while a stone of its colour could still join it (rule 5, as
// LEMMAS.md's A20 puts it); a group nothing could join comes off (rule 6); and two passes end the
// game, its land counted with komi (rule 7). Every board is size 9's.

import { percent, SIDE_NAME } from "../words";
import { komiForSize, radiusForSize } from "../board/sizes";
import type { Board, Color, Point, Position, Stone } from "../board/rules";
import { groupsOf, joined, placeIf, stoneAt, type LessonStep } from "./lesson";

const SIZE = 9;
const RADIUS = radiusForSize(SIZE);
const KOMI = komiForSize(SIZE);

const stone = (c: Color, x: number, y: number): Stone => ({ x, y, c });

/** A board of `stones`, `toMove` to play, with no komi: komi matters only once a game is counted. */
function board(stones: readonly Stone[], toMove: Color): Position {
  return { radius: RADIUS, komi: 0, stones, toMove, passes: 0 };
}

// ---- Land ----

const land: LessonStep = {
  title: "Land",
  idea: "Land is claimed by its nearest stone.",
  task: "Place one white stone that holds more than half the board.",
  start: board([stone("B", 0.36, 0.56)], "W"),
  balance: true,
  judge: ({ analysis }) => {
    const held = `White holds ${percent(analysis.score.W)}.`;
    return analysis.score.W > 0.5 ? { done: held } : { failed: held };
  },
};

// ---- Groups ----

const groups: LessonStep = {
  title: "Groups",
  idea: "Stones on one unbroken patch of land.",
  task: "With one black stone, split White in two and join Black into one.",
  start: board([stone("W", 0.27, 0.5), stone("W", 0.73, 0.5), stone("B", 0.5, 0.16), stone("B", 0.5, 0.84)], "B"),
  judge: (now) => {
    const white = groupsOf(now, "W"), black = groupsOf(now, "B");
    if (white > 1 && black === 1) return { done: "One stone did both." };
    if (white === 1 && black > 1) return { failed: "White's still one group, and Black's still two." };
    return { failed: white === 1 ? "White's still one group." : "Black's still in two groups." };
  },
};

// ---- A way out, and capturing ----
//
// A pair of black stones, one group, in a ring of white stones, open to their friends below by one
// stone's width. A black stone in the opening joins them to their friends; a white one shuts them
// in, and takes them both.

/** The pair's height on the board, and how far apart they stand: close, but not touching. */
const PAIR_Y = 0.38;
const PAIR_APART = 2.5 * RADIUS;
const LEFT: Point = { x: 0.5 - PAIR_APART / 2, y: PAIR_Y };
const RIGHT: Point = { x: 0.5 + PAIR_APART / 2, y: PAIR_Y };
const PAIR = [LEFT, RIGHT];
/**
 * The ring's distance from the pair, and between its own stones: as far as the pair stand apart, so
 * that it and they lie on one even lattice of triangles, too small for a stone to fit between any
 * three, but with room for one in the opening.
 */
const RING = PAIR_APART;
/** The lattice's height, a row above or below the pair. */
const ROW = Math.sqrt(RING ** 2 - (PAIR_APART / 2) ** 2);
/** The opening: straight below the pair, between them, where the ring's last stone would be. */
const OPENING: Point = { x: 0.5, y: PAIR_Y + ROW };
/** One of the pair's friends. */
const FRIEND: Point = { x: 0.5, y: 0.86 };

/** A point `degrees` round from straight right of `from`, clockwise as the board is drawn, `RING` away. */
function around(from: Point, degrees: number): Point {
  const angle = (degrees * Math.PI) / 180;
  return { x: from.x + RING * Math.cos(angle), y: from.y + RING * Math.sin(angle) };
}

function ringed(toMove: Color): Position {
  const ring = [
    ...[120, 180, 240].map((degrees) => around(LEFT, degrees)),
    { x: 0.5, y: PAIR_Y - ROW },
    ...[300, 0, 60].map((degrees) => around(RIGHT, degrees)),
  ];
  return board(
    [
      ...PAIR.map(({ x, y }) => stone("B", x, y)),
      ...ring.map(({ x, y }) => stone("W", x, y)),
      stone("B", 0.2, 0.84),
      stone("B", FRIEND.x, FRIEND.y),
      stone("B", 0.8, 0.84),
    ],
    toMove,
  );
}

/** Whether the pair have come off the board. */
const taken = (now: Board): boolean => PAIR.every((at) => stoneAt(now, at) < 0);
/** Whether the pair are in one group with their friends. */
const out = (now: Board): boolean => joined(now, LEFT, FRIEND);

const wayOut: LessonStep = {
  title: "A way out",
  idea: "A group lives while a stone of its colour could still join it. Land no new stone could reach is dark.",
  task: "Get the two black stones out before White shuts them in.",
  start: ringed("B"),
  // White shuts them in, if the opening is still open.
  answer: (rules, now) => placeIf(rules, now, OPENING, taken),
  judge: (now) => {
    if (taken(now)) return { failed: "White shut them in." };
    if (out(now)) return { done: "Out, and joined to their friends." };
    return null;
  },
};

const capturing: LessonStep = {
  title: "Capturing",
  idea: "A group nothing could join comes off the board, all at once.",
  task: "Shut the two black stones in.",
  start: ringed("W"),
  // Black gets out, if the opening is still open.
  answer: (rules, now) => placeIf(rules, now, OPENING, out),
  judge: (now) => {
    if (taken(now)) return { done: "Shut in, and both taken." };
    if (out(now)) return { failed: "They got out." };
    return null;
  },
};

// ---- The end ----
//
// A board played out: each side's stones in rows, every place a stone fits inside a side's land
// one stone wide, so a stone there is either its owner's, and changes nothing, or the other side's,
// and is taken at once. One opening is left on the front, two stones wide, and it decides the game:
// passing now loses it for White by 1.2%, and a white stone anywhere in it first wins it by 0.4% or
// more.

/**
 * The board, row by row from the top: a stone of either colour, or "." for a place left open. The
 * rows fill the board from edge to edge, as close as stones can be with none fitting between; every
 * other one has a stone fewer, set half a step across.
 */
const PLAYED_OUT = [
  "WWWWWWW",
  "W.WW.W",
  "WWWWWWW",
  "BBBWWW",
  "BBB..BB",
  "BBBBBB",
  "B.BB.BB",
  "BBBBBB",
];

function rowsOf(rows: readonly string[]): Stone[] {
  const span = 1 - 2 * RADIUS;
  const across = span / (rows[0]!.length - 1), down = span / (rows.length - 1);
  return rows.flatMap((row, i) =>
    [...row].flatMap((c, j) =>
      c === "B" || c === "W" ? [stone(c, RADIUS + (i % 2 ? across / 2 : 0) + j * across, RADIUS + i * down)] : [],
    ),
  );
}

const theEnd: LessonStep = {
  title: "The end",
  idea: `Two passes in a row end the game, and the land is counted. White gets ${percent(KOMI)} for moving second.`,
  task: "Black passed. Win the game.",
  start: { radius: RADIUS, komi: KOMI, stones: rowsOf(PLAYED_OUT), toMove: "W", passes: 1 },
  balance: true,
  passing: true,
  // Black has nothing left to play.
  answer: () => ({ kind: "pass" }),
  judge: ({ analysis }, ended) => {
    if (!ended) return null;
    const { winner, margin } = analysis;
    if (!winner) return { failed: "A tie." };
    const result = `${SIDE_NAME[winner]} wins by ${percent(margin)}.`;
    return winner === "W" ? { done: result } : { failed: result };
  },
};

export const RULES_LESSON = [land, groups, wayOut, capturing, theEnd] as const satisfies readonly LessonStep[];
