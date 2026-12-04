// A review as one page takes part in it: its socket, who's here and who leads, its chat, and its
// board, shared with everyone else's (see server/src/reviews.rs).
//
// One person leads. Their board is the review's: each change to its tree goes to the server as the
// whole tree, as SGF, and each step as where they are in it, and everyone else's page takes these
// in. A page that doesn't lead follows: its board goes wherever the leader goes. Any press of its
// own steps away, and it stops following, until Back to them; a move tried meanwhile is its own,
// on its board alone (AnalysisBoard's `own`), and goes when it follows again. Handed the lead, a
// page's own moves become the review's, and everyone follows it there.
//
// Kept apart from the review's page, which only shows it, so it can be tested without a page: the
// socket and the rules are passed in, and stood in for in the tests.

import { AnalysisBoard, type AnalysisRules, type Sharing } from "../analysis/analysisBoard.svelte";
import { SgfError } from "../analysis/sgf";
import { moveNumber, type TreeNode } from "../analysis/tree.svelte";
import { liveSocket, type LiveHandlers, type LiveSocket } from "../live/socket";
import type { FromReview, GameRecord, Here, NodePath, PlayerName, Remark, ReviewRefusal, ToReview } from "../live/wire";

type ReviewMessage = Extract<ToReview, { type: "review" }>;

/** How long after the last key typed into a note the leader's tree goes to the others. */
export const NOTE_PAUSE_MS = 600;

/** Why the server didn't do what this page sent, in words. */
export const REFUSED: Record<ReviewRefusal, string> = {
  notLeading: "Someone else leads now.",
  notHost: "Only the host can do that.",
  nameless: "Join the chat first.",
  notHere: "They've left.",
  yourself: "You can't remove yourself.",
  emptyMessage: "Say something first.",
  longMessage: "That's too long to send: 500 characters at most.",
  badTitle: "A title is 1 to 80 characters.",
  tooBig: "This review is too big to save.",
  notSaved: "The server couldn't save that. Try again.",
};

export interface ReviewRoomOptions {
  /** This page's player started a review of their own from its board: the page goes to it. */
  opened(review: string): void;
  /** Opens a socket that reconnects by itself; `liveSocket` unless stood in for. */
  openSocket?: <In, Out>(path: string, handlers: LiveHandlers<In>) => LiveSocket<Out>;
}

export class ReviewRoom implements Sharing {
  title = $state("");
  host = $state.raw<PlayerName | null>(null);
  public = $state(true);
  /** The game it goes over, and its record. */
  game = $state(0);
  record = $state.raw<GameRecord | null>(null);
  here = $state.raw<Here>({ people: [], leader: null });
  /** Who this page is, or null for nobody: it can follow, but not talk or lead. */
  you = $state.raw<PlayerName | null>(null);
  chat = $state.raw<readonly Remark[]>([]);
  /** The review's tree on this page, and what's on this board alone. Null until the review arrives. */
  board = $state.raw<AnalysisBoard | null>(null);
  /** Whether this board goes where the leader goes. */
  following = $state(true);
  /** Where the leader is, on this page's tree. */
  leaderAt = $state.raw<TreeNode | null>(null);
  connected = $state(false);
  /** Why the page can't go on, when it can't: shown in place of the review. */
  stopped = $state.raw<{ text: string; reload: boolean } | null>(null);
  /** Whether the host deleted the review: the board stays, this page's own now, and nothing's saved. */
  deleted = $state(false);
  /** Something to tell this page's player, such as why what they asked wasn't done. */
  notice = $state.raw<{ text: string } | null>(null);

  readonly #key: string;
  readonly #rules: AnalysisRules;
  readonly #options: ReviewRoomOptions;
  #socket: LiveSocket<FromReview> | null = null;
  /** Where the leader is, as the room says it: `leaderAt` is the node it leads to on this page's tree. */
  #leaderPath: NodePath = [];
  /** A change to a note, waiting for the typing to pause before it goes. */
  #noteWaiting: ReturnType<typeof setTimeout> | undefined;

  constructor(key: string, rules: AnalysisRules, options: ReviewRoomOptions) {
    this.#key = key;
    this.#rules = rules;
    this.#options = options;
  }

  /** Whether this page's player leads: what's done on its board is the review's. */
  get leading(): boolean {
    return !!this.you && this.here.leader === this.you.name;
  }

  /** Whether this page's player started the review, and keeps order in it. */
  get hosting(): boolean {
    return !!this.you && this.you.name === this.host?.name;
  }

  /** Whether this page's player played the game, so may ask for a rematch from here. */
  get played(): boolean {
    const record = this.record;
    return !!this.you && !!record && [record.black.name, record.white.name].includes(this.you.name);
  }

  /** Where someone else leads this board from, to mark on its tree: null while this page leads, or nobody does. */
  get leaderMark(): { node: TreeNode; name: string } | null {
    const name = this.here.leader;
    if (!this.leaderAt || !name || this.leading || this.deleted) return null;
    return { node: this.leaderAt, name };
  }

  /** Opens the review's socket. */
  connect(): void {
    const open = this.#options.openSocket ?? liveSocket;
    this.#socket = open<ToReview, FromReview>(`/ws/review/${this.#key}`, {
      onopen: () => {
        this.connected = true;
        this.#socket?.send({ type: "join", rules: this.#rules.version });
      },
      onmessage: (message) => this.#receive(message),
      ondrop: () => (this.connected = false),
    });
  }

  close(): void {
    this.#sendNote();
    this.#socket?.close();
  }

  /** Opens the socket again, as whoever this browser now plays as: after it becomes a guest, say. */
  reconnect(): void {
    this.#socket?.close();
    this.connected = false;
    this.connect();
  }

  // ---- What the board tells the room (Sharing) ----

  moved(): void {
    if (this.leading) this.#send({ type: "show", at: this.#leaderHere() });
    else this.following = false;
  }

  edited(note: boolean): void {
    if (!this.leading) return;
    clearTimeout(this.#noteWaiting);
    if (note) this.#noteWaiting = setTimeout(() => this.#sendNote(), NOTE_PAUSE_MS);
    else this.#sendTree();
  }

  // ---- What this page's player does ----

  /** Follows the leader again, wherever they are, and drops the moves tried on this board alone. */
  backToLeader(): void {
    if (!this.board) return;
    this.board.dropOwn();
    this.following = true;
    if (this.leaderAt) this.board.follow(this.leaderAt);
  }

  /** Says something in the review's chat, at the node shown, or the review's node it was tried from. */
  say(text: string): void {
    const from = this.#sharedHere();
    if (!from || !this.board) return;
    this.#send({ type: "say", text, at: this.board.sharedPath(from), moves: moveNumber(from) });
  }

  /** Goes to where a remark was made, if the tree still has it: a step, like any press. */
  goTo(remark: Remark): void {
    this.board?.show(this.board.sharedAt(remark.at));
  }

  handLead(to: string): void {
    this.#send({ type: "handLead", to });
  }

  takeLead(): void {
    this.#send({ type: "takeLead" });
  }

  remove(name: string): void {
    this.#send({ type: "remove", name });
  }

  rename(title: string): void {
    this.#send({ type: "rename", title });
  }

  makePublic(): void {
    this.#send({ type: "makePublic" });
  }

  delete(): void {
    this.#send({ type: "delete" });
  }

  /** Starts a review of this player's own from this board, its own moves and all, and goes to it. */
  newReviewFromHere(): void {
    const board = this.board;
    if (!board) return;
    const from = board.sharedFrom(board.current);
    this.#send({
      type: "newReview",
      tree: board.reviewRecord(true),
      at: board.wholePath(board.current),
      from: board.sharedPath(from),
      moves: moveNumber(from),
    });
  }

  // ---- What the server says ----

  #receive(message: ToReview): void {
    switch (message.type) {
      case "review":
        return this.#start(message);
      case "changed":
      case "tree":
        if (this.#take(message.tree)) this.#leaderWent(message.at);
        return;
      case "shown":
        return this.#leaderWent(message.at);
      case "here":
        return this.#heard(message.here);
      case "said":
        this.chat = [...this.chat, message.remark];
        return;
      case "renamed":
        this.title = message.title;
        return;
      case "madePublic":
        this.public = true;
        return;
      case "opened":
        return this.#options.opened(message.review);
      case "deleted":
        // What's on the board stays, all of it this page's own now.
        this.deleted = true;
        this.board?.shareOwn();
        this.board?.share(null);
        this.#socket?.close();
        return;
      case "removed":
        return this.#stop("You were removed from this review.", false);
      case "refused":
        // A change that came too late to lead is followed by the tree as the server has it.
        this.notice = { text: REFUSED[message.reason] };
        return;
      case "reload":
        return this.#stop("This page is out of date: the rules have changed since it was loaded.", true);
      case "missing":
        return this.#stop("There's no such review.", false);
    }
  }

  /**
   * Takes in the review as it stands: on first connecting, and again on reconnecting. A leader who
   * still leads keeps their own board, and sends it: what they did while the connection was down
   * never reached the room.
   */
  #start(review: ReviewMessage): void {
    const first = !this.board;
    const stillLeads = !first && this.leading && review.here.leader === review.you?.name;
    this.title = review.title;
    this.host = review.host;
    this.public = review.public;
    this.game = review.game;
    this.record = review.record;
    this.you = review.you;
    this.chat = review.chat;
    if (first) {
      try {
        const board = AnalysisBoard.ofReview(this.#rules, this.#key, review.game, review.record, review.tree);
        board.share(this);
        this.board = board;
      } catch (e) {
        return this.#stop(e instanceof SgfError ? `This review can't be read: ${e.message}.` : String(e), false);
      }
    } else if (!stillLeads && !this.#take(review.tree)) {
      return;
    }
    this.#heard(review.here, true);
    if (stillLeads) this.#sendTree();
    else this.#leaderWent(review.at);
    // A review opens where its leader last was, whoever opens it.
    if (first && this.leaderAt) this.board!.follow(this.leaderAt);
  }

  /** Takes in the review's tree, around this board's own moves. False if it can't be read, which stops the page. */
  #take(tree: string | null): boolean {
    try {
      this.board?.takeShared(tree);
      return true;
    } catch (e) {
      if (!(e instanceof SgfError)) throw e;
      this.#stop(`This review can't be read: ${e.message}.`, false);
      return false;
    }
  }

  /** The leader is at `at` now: a following board goes there too. */
  #leaderWent(at: NodePath): void {
    const board = this.board;
    if (!board) return;
    this.#leaderPath = at;
    // A path the tree doesn't have, as can't happen from a leader's own page, leaves them at the start.
    this.leaderAt = board.sharedAt(at) ?? board.tree.root;
    if (this.following && !this.leading) board.follow(this.leaderAt);
  }

  /** Takes in who's here and who leads. Handed the lead, this page's own moves are the review's, and everyone comes here. */
  #heard(here: Here, starting = false): void {
    const led = this.leading;
    this.here = here;
    if (this.leading && !led && !starting) {
      this.board?.shareOwn();
      this.following = true;
      this.#sendTree();
    } else if (!this.leading && led) {
      this.following = true;
      if (this.leaderAt) this.board?.follow(this.leaderAt);
    }
  }

  /** Sends the whole tree, and where this board is in it, as the leader's: any note waiting goes with it. */
  #sendTree(): void {
    const board = this.board;
    if (!board || !this.leading) return;
    clearTimeout(this.#noteWaiting);
    this.#noteWaiting = undefined;
    this.#send({ type: "change", tree: board.reviewRecord(), at: this.#leaderHere() });
  }

  /** Sends a note that's waiting, if there is one. */
  #sendNote(): void {
    if (this.#noteWaiting === undefined) return;
    this.#sendTree();
  }

  /** Where this board is, for the leader, whose board has nothing of its own: the leader is here. */
  #leaderHere(): NodePath {
    const board = this.board!;
    this.leaderAt = board.current;
    this.#leaderPath = board.sharedPath(board.current);
    return this.#leaderPath;
  }

  /** The review's node shown, or the one this board's own moves were tried from. */
  #sharedHere(): TreeNode | null {
    return this.board ? this.board.sharedFrom(this.board.current) : null;
  }

  #send(message: FromReview): void {
    this.#socket?.send(message);
  }

  #stop(text: string, reload: boolean): void {
    this.stopped = { text, reload };
    this.#socket?.close();
  }
}
