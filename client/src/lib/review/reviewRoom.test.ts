// A review as pages take part in it, with their sockets and the rules stood in for (the rules by
// ../board/standInRules.ts). The test is the server: it hears what each page sends, and passes the
// leader's tree on to the others, as server/src/reviews/room.rs does. See ./reviewRoom.svelte.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Move } from "../board/rules";
import { standInRules } from "../board/standInRules";
import { moveNumber } from "../analysis/tree.svelte";
import type { LiveHandlers, LiveSocket } from "../live/socket";
import type { FromReview, GameRecord, Here, ToReview } from "../live/wire";
import { NOTE_PAUSE_MS, REFUSED, ReviewRoom } from "./reviewRoom.svelte";

const rules = standInRules();
const at = (x: number): Move => ({ kind: "place", x, y: 0.5 });
const MAPLE = { name: "maple", guest: false };
const COMBOS = { name: "Combos", guest: true };

const RECORD: GameRecord = {
  black: MAPLE,
  white: COMBOS,
  size: 9,
  radius: 1 / 18,
  komi: 0.09,
  moves: [0.1, 0.2, 0.3, 0.4].map(at),
  result: { endedBy: "resignation", winner: "W", margin: null },
  ratings: null,
};

const here = (leader: string | null): Here => ({ people: [MAPLE, COMBOS], leader });

/** A page in the review, as `you`, whose socket is a stand-in: what it sent, and a way to be the server to it. */
function pageOf(you: typeof MAPLE) {
  const sent: FromReview[] = [];
  let handlers: LiveHandlers<ToReview> | null = null;
  const opened: string[] = [];
  const room = new ReviewRoom("k3f9", rules, {
    opened: (review) => opened.push(review),
    openSocket: <In, Out>(_path: string, h: LiveHandlers<In>): LiveSocket<Out> => {
      handlers = h as unknown as LiveHandlers<ToReview>;
      return { send: (message) => sent.push(message as FromReview), close: () => {} } as LiveSocket<Out>;
    },
  });
  room.connect();
  const hear = (message: ToReview) => handlers!.onmessage(message);
  /** The socket opening, and the server sending the review as it has it. */
  const join = (tree: string | null = null, at = [0, 0, 0, 0]) => {
    handlers!.onopen?.();
    hear({ type: "review", title: "maple vs Combos", host: MAPLE, public: true, game: 7, record: RECORD, tree, at, here: here("maple"), you, chat: [] });
  };
  join();
  /** What the page last sent of a kind. */
  const last = <T extends FromReview["type"]>(type: T) => sent.findLast((message) => message.type === type) as Extract<FromReview, { type: T }>;
  return { room, board: room.board!, sent, hear, join, last, opened };
}

/** The leader's page and a follower's, the server passing on whatever the leader sends. */
function twoPages() {
  const maple = pageOf(MAPLE);
  const combos = pageOf(COMBOS);
  const passOn = () => {
    for (const message of maple.sent.splice(0)) {
      if (message.type === "change") combos.hear({ type: "changed", tree: message.tree, at: message.at });
      if (message.type === "show") combos.hear({ type: "shown", at: message.at });
    }
  };
  return { maple, combos, passOn };
}

describe("ReviewRoom", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens where the leader last was, the host leading", () => {
    const { room, board, sent } = pageOf(MAPLE);
    expect(sent[0]).toEqual({ type: "join", rules: "stand-in" });
    expect(room.leading && room.hosting).toBe(true);
    expect(moveNumber(board.current)).toBe(4);
  });

  it("takes a follower's board wherever the leader goes, and with whatever they try", () => {
    const { maple, combos, passOn } = twoPages();
    maple.board.walk(-2);
    maple.board.play(at(0.6));
    passOn();
    expect(maple.last("change")).toBeUndefined();
    expect(combos.board.current.action).toEqual({ kind: "move", move: { ...at(0.6), color: "B" } });
    expect(combos.board.linesTried).toBe(1);
    maple.board.toStart();
    passOn();
    expect(combos.board.current).toBe(combos.board.tree.root);
    expect(combos.room.following).toBe(true);
  });

  it("steps a follower away at any press of theirs, their moves their own, until Back to the leader", () => {
    const { maple, combos, passOn } = twoPages();
    combos.board.back();
    expect(combos.room.following).toBe(false);
    combos.board.play(at(0.7));
    expect(combos.board.own.has(combos.board.current)).toBe(true);
    expect(combos.sent.some((message) => message.type === "change" || message.type === "show")).toBe(false);

    // The leader's tree comes in around the follower's own move.
    maple.board.play(at(0.8));
    passOn();
    expect(combos.board.own.size).toBe(1);
    expect(combos.board.current.action).toEqual({ kind: "move", move: { ...at(0.7), color: "W" } });

    combos.room.backToLeader();
    expect(combos.board.own.size).toBe(0);
    expect(combos.board.current.action).toEqual({ kind: "move", move: { ...at(0.8), color: "B" } });
    expect(combos.room.following).toBe(true);
  });

  it("makes a follower's own moves the review's when they're handed the lead", () => {
    const { maple, combos } = twoPages();
    combos.board.play(at(0.7));
    maple.room.handLead("Combos");
    expect(maple.last("handLead")).toEqual({ type: "handLead", to: "Combos" });
    combos.hear({ type: "here", here: here("Combos") });
    expect(combos.room.leading).toBe(true);
    expect(combos.board.own.size).toBe(0);
    const change = combos.last("change");
    expect(change.at).toEqual([0, 0, 0, 0, 0]);
    expect(change.tree).toContain("B[0.7,0.5]");
  });

  it("sends a note once the typing pauses, or with the next change", () => {
    const maple = pageOf(MAPLE);
    maple.board.comment("The corner");
    maple.board.comment("The corner first");
    expect(maple.last("change")).toBeUndefined();
    vi.advanceTimersByTime(NOTE_PAUSE_MS);
    expect(maple.last("change").tree).toContain("C[The corner first]");
    maple.board.comment("The corner, then the cut");
    maple.board.play(at(0.9));
    expect(maple.sent.filter((message) => message.type === "change")).toHaveLength(2);
  });

  it("takes the tree as the server has it when a change comes too late to lead", () => {
    const { combos } = twoPages();
    combos.hear({ type: "here", here: here("Combos") });
    combos.board.play(at(0.9));
    combos.hear({ type: "here", here: here("maple") });
    combos.hear({ type: "refused", reason: "notLeading" });
    combos.hear({ type: "tree", tree: null, at: [0, 0] });
    expect(combos.board.linesTried + combos.board.mainLineMoves).toBe(4);
    expect(moveNumber(combos.board.current)).toBe(2);
    expect(combos.room.notice).toEqual({ text: REFUSED.notLeading });
  });

  it("keeps what the leader did while the connection was down, and sends it once it's back", () => {
    const maple = pageOf(MAPLE);
    maple.board.play(at(0.9));
    maple.sent.length = 0;
    maple.join();
    expect(moveNumber(maple.board.current)).toBe(5);
    expect(maple.last("change")).toEqual({ type: "change", tree: maple.board.reviewRecord(), at: [0, 0, 0, 0, 0] });
  });

  it("takes the review as the server has it on reconnecting, if someone else leads", () => {
    const { combos } = twoPages();
    combos.board.play(at(0.7));
    combos.join(null, [0, 0]);
    expect(combos.board.own.size).toBe(1);
    expect(combos.sent.some((message) => message.type === "change")).toBe(false);
  });

  it("says where in the tree a remark was made, and goes there", () => {
    const { combos } = twoPages();
    combos.board.walk(-1);
    combos.board.play(at(0.7));
    combos.room.say("What about here?");
    expect(combos.last("say")).toEqual({ type: "say", text: "What about here?", at: [0, 0, 0], moves: 3 });
    combos.room.goTo({ by: MAPLE, at: [0], moves: 1, what: { kind: "said", text: "gg" } });
    expect(moveNumber(combos.board.current)).toBe(1);
  });

  it("starts a review of one's own from a board, its own moves and all", () => {
    const { combos } = twoPages();
    combos.board.walk(-1);
    combos.board.play(at(0.7));
    combos.room.newReviewFromHere();
    const asked = combos.last("newReview");
    expect([asked.at, asked.from, asked.moves]).toEqual([[0, 0, 0, 1], [0, 0, 0], 3]);
    expect(asked.tree).toContain("W[0.7,0.5]");
    combos.hear({ type: "opened", review: "a1b2" });
    expect(combos.opened).toEqual(["a1b2"]);
  });

  it("keeps the board, its own now, when the review is deleted", () => {
    const { combos } = twoPages();
    combos.board.play(at(0.7));
    combos.hear({ type: "deleted" });
    expect(combos.room.deleted).toBe(true);
    expect(combos.board.own.size).toBe(0);
    expect(combos.board.canDelete).toBe(true);
  });
});
