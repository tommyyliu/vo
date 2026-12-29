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
  dead: [],
};

const here = (leader: string | null): Here => ({ people: [MAPLE, COMBOS], leader });

/** A page in the review, as `you`, whose socket is a stand-in: what it sent, and a way to be the server to it. */
function pageOf(you: typeof MAPLE | null, presence = here("maple"), position?: number[], fingerprint?: string) {
  const sent: FromReview[] = [];
  let handlers: LiveHandlers<ToReview> | null = null;
  const opened: string[] = [];
  const room = new ReviewRoom("k3f9", rules, {
    at: position,
    fingerprint,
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
    hear({ type: "review", title: "maple vs Combos", host: MAPLE, public: true, unlisted: false, game: 7, record: RECORD, tree, at, here: presence, you, chat: [] });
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
    expect(room.notice).toBe(null);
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
  });

  it("keeps a follower's board with the leader's: a press of its own does nothing", () => {
    const { combos } = twoPages();
    combos.board.back();
    expect(moveNumber(combos.board.current)).toBe(4);
    expect(combos.board.play(at(0.7))).toBe(false);
    combos.board.comment("Mine");
    expect(combos.board.current.comment).toBe("");
    expect(combos.board.canDelete).toBe(false);
    expect(combos.sent.some((message) => message.type === "change" || message.type === "show")).toBe(false);
  });

  it("lets an anonymous viewer explore while the host is away, including during the grace period", () => {
    const away = { people: [], leader: "maple" };
    const { room, board, sent, hear } = pageOf(null, away);
    expect(room.exploring).toBe(true);
    expect(room.liveLeader).toBeNull();
    board.back();
    expect(moveNumber(board.current)).toBe(3);
    expect(board.play(at(0.7))).toBe(false);
    board.comment("Mine");
    expect(board.current.comment).toBe("");
    expect(board.setupPress("B", { x: 0.5, y: 0.5 })).toBeNull();
    expect(board.canDelete).toBe(false);
    hear({ type: "here", here: here("maple") });
    hear({ type: "shown", at: [0] });
    expect(moveNumber(board.current)).toBe(3);
    room.followLive();
    expect(moveNumber(board.current)).toBe(1);
    expect(board.following).toBe(true);
    expect(sent.map((m) => m.type)).toEqual(["join"]);
  });

  it("defaults to Explore on host departure even with a delegate, and allows following the delegate", () => {
    const { room, board, hear } = pageOf(null);
    hear({ type: "here", here: here("Combos") });
    expect(board.following).toBe(true);
    hear({ type: "here", here: { people: [COMBOS], leader: "Combos" } });
    expect(room.exploring).toBe(true);
    hear({ type: "shown", at: [] });
    expect(moveNumber(board.current)).toBe(4);
    room.followLive();
    expect(board.current).toBe(board.tree.root);
    hear({ type: "here", here: { people: [], leader: null } });
    expect(room.exploring).toBe(true);
    hear({ type: "here", here: here("maple") });
    expect(board.following).toBe(true);
  });

  it("keeps a viewer's place through edits and reconnects, then catches up when handed the lead", () => {
    const { maple, combos, passOn } = twoPages();
    combos.room.explore();
    combos.board.back();
    maple.board.play(at(0.8));
    passOn();
    expect(moveNumber(combos.board.current)).toBe(3);
    expect(combos.board.mainLineMoves).toBe(5);
    combos.join(maple.board.reviewRecord(), [0, 0, 0, 0, 0]);
    expect(moveNumber(combos.board.current)).toBe(3);
    combos.hear({ type: "here", here: here("Combos") });
    expect(combos.room.exploring).toBe(false);
    expect(moveNumber(combos.board.current)).toBe(5);
    expect(combos.last("show")).toBeUndefined();
  });

  it("opens a linked position in Explore without moving a leader and falls back for a missing path", () => {
    const viewer = pageOf(null, here("maple"), []);
    expect(viewer.board.current).toBe(viewer.board.tree.root);
    expect(viewer.room.exploring).toBe(true);
    viewer.room.goTo({ by: MAPLE, at: [0], moves: 1, what: { kind: "said", text: "Here" } });
    expect(moveNumber(viewer.board.current)).toBe(1);
    expect(viewer.last("show")).toBeUndefined();
    expect(moveNumber(pageOf(MAPLE, here("maple"), []).board.current)).toBe(4);
    const missing = pageOf(null, here("maple"), [1]);
    expect(missing.board.following).toBe(true);
    expect(missing.room.notice?.text).toContain("no longer");
  });

  it("rejects a stale link when another move now occupies the same path", () => {
    const { room, board } = pageOf(MAPLE);
    board.toStart();
    board.play(at(0.85));
    const query = new URLSearchParams(room.positionQuery());
    const fingerprint = query.get("board")!;
    expect(query.get("at")).toBe("1");
    const viewer = pageOf(null, here("maple"), [0], fingerprint);
    expect(viewer.room.notice?.text).toContain("no longer");
    expect(viewer.board.following).toBe(true);
    expect(moveNumber(viewer.board.current)).toBe(4);
  });

  it("asks to show something, and is heard by whoever leads, who hands the lead on", () => {
    const { maple, combos } = twoPages();
    combos.room.askToShow();
    expect(combos.last("askToShow")).toEqual({ type: "askToShow" });
    expect(combos.room.asked).toBe(true);
    maple.hear({ type: "asked", name: "Combos" });
    expect(maple.room.asking).toEqual(["Combos"]);
    maple.room.handLead("Combos");
    expect(maple.last("handLead")).toEqual({ type: "handLead", to: "Combos" });
    expect(maple.room.asking).toEqual([]);
    expect(combos.room.notice).toBe(null);
    combos.hear({ type: "here", here: here("Combos") });
    expect(combos.room.leading && !combos.room.asked).toBe(true);
    expect(combos.room.notice).toEqual({ text: "You lead" });
    combos.board.play(at(0.7));
    expect(combos.last("change").at).toEqual([0, 0, 0, 0, 0]);
  });

  it("lets go of an asking once its asker leads, or has gone", () => {
    const maple = pageOf(MAPLE);
    maple.hear({ type: "asked", name: "Combos" });
    maple.hear({ type: "here", here: { people: [MAPLE], leader: "maple" } });
    expect(maple.room.asking).toEqual([]);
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
    combos.join(null, [0, 0]);
    expect(moveNumber(combos.board.current)).toBe(2);
    expect(combos.sent.some((message) => message.type === "change")).toBe(false);
  });

  it("says where in the tree a remark was made, and takes everyone there, if it leads", () => {
    const { maple, combos } = twoPages();
    combos.room.say("What about here?");
    expect(combos.last("say")).toEqual({ type: "say", text: "What about here?", at: [0, 0, 0, 0], moves: 4 });
    const remark = { by: MAPLE, at: [0], moves: 1, what: { kind: "said" as const, text: "gg" } };
    combos.room.goTo(remark);
    expect(moveNumber(combos.board.current)).toBe(4);
    maple.room.goTo(remark);
    expect(moveNumber(maple.board.current)).toBe(1);
    expect(maple.last("show")).toEqual({ type: "show", at: [0] });
  });

  it("starts a review of one's own from this one as it stands", () => {
    const { combos } = twoPages();
    combos.room.newReviewFromHere();
    const asked = combos.last("newReview");
    expect([asked.at, asked.moves]).toEqual([[0, 0, 0, 0], 4]);
    expect(asked.tree).toContain("W[0.4,0.5]");
    combos.hear({ type: "opened", review: "a1b2" });
    expect(combos.opened).toEqual(["a1b2"]);
  });

  it("frees the board, its own now, when the review is deleted", () => {
    const { combos } = twoPages();
    combos.hear({ type: "deleted" });
    expect(combos.room.deleted).toBe(true);
    expect(combos.board.following).toBe(false);
    expect(combos.board.play(at(0.7))).toBe(true);
  });
});
