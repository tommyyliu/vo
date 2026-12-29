// A review as one page takes part in it: its socket, who's here and who leads, its chat, and its
// board, shared with everyone else's (see server/src/reviews.rs).
//
// One person leads. Their board is the review's: each change to its tree goes to the server as the
// whole tree, as SGF, and each step as where they are in it, and everyone else's page takes these
// in. Viewers can follow live or explore the same tree locally.
//
// Kept apart from the review's page, which only shows it, so it can be tested without a page: the
// socket and the rules are passed in, and stood in for in the tests.

import { AnalysisBoard, type AnalysisRules, type Sharing } from "../analysis/analysisBoard.svelte";
import { SgfError } from "../analysis/sgf";
import { moveNumber, nodeAt, pathTo, type TreeNode } from "../analysis/tree.svelte";
import type { Rules } from "../board/rules";
import { liveSocket, type LiveHandlers, type LiveSocket } from "../live/socket";
import type { FromReview, GameRecord, Here, NodePath, PlayerName, Remark, ReviewRefusal, ToReview } from "../live/wire";

type ReviewRules = AnalysisRules & Pick<Rules, "fingerprint">;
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
  /** A link to a specific node opens there in Explore, for viewers only. */
  at?: NodePath | null;
  fingerprint?: string | null;
  /** This page's player started a review of their own from its board: the page goes to it. */
  opened(review: string): void;
  /** Opens a socket that reconnects by itself; `liveSocket` unless stood in for. */
  openSocket?: <In, Out>(path: string, handlers: LiveHandlers<In>) => LiveSocket<Out>;
}

export class ReviewRoom implements Sharing {
  title = $state("");
  host = $state.raw<PlayerName | null>(null);
  public = $state(true);
  unlisted = $state(false);
  /** Absent a choice, follow while the host is here. A viewer who steps away keeps their place. */
  #mode = $state<"live" | "explore" | null>(null);
  #liveAt: NodePath = [];
  /** The game it goes over, and its record: null for a review of a tree alone, such as a file's. */
  game = $state<number | null>(null);
  record = $state.raw<GameRecord | null>(null);
  here = $state.raw<Here>({ people: [], leader: null });
  /** Who this page is, or null for nobody: it can follow, but not talk or lead. */
  you = $state.raw<PlayerName | null>(null);
  chat = $state.raw<readonly Remark[]>([]);
  /** The review's tree on this page. Null until the review arrives. */
  board = $state.raw<AnalysisBoard | null>(null);
  /** Who's asked to be handed the lead, to show something: heard by whoever leads, and the host. */
  asking = $state.raw<readonly string[]>([]);
  /** Whether this page's player has asked to be handed the lead, since the lead last changed. */
  asked = $state(false);
  connected = $state(false);
  /** Why the page can't go on, when it can't: shown in place of the review. */
  stopped = $state.raw<{ text: string; reload: boolean } | null>(null);
  /** Whether the host deleted the review: the board stays, this page's own now, and nothing's saved. */
  deleted = $state(false);
  /** Something to tell this page's player, such as why what they asked wasn't done. */
  notice = $state.raw<{ text: string } | null>(null);

  readonly #key: string;
  readonly #rules: ReviewRules;
  readonly #options: ReviewRoomOptions;
  #socket: LiveSocket<FromReview> | null = null;
  /** A change to a note, waiting for the typing to pause before it goes. */
  #noteWaiting: ReturnType<typeof setTimeout> | undefined;

  constructor(key: string, rules: ReviewRules, options: ReviewRoomOptions) {
    this.#key = key;
    this.#rules = rules;
    this.#options = options;
  }

  /** Whether this page's player leads: what's done on its board is the review's. */
  get leading(): boolean {
    return !!this.you && this.here.leader === this.you.name;
  }

  get liveLeader(): string | null {
    // The server reserves the lead for a few seconds after a disconnect.
    return this.here.people.some((player) => player.name === this.here.leader) ? this.here.leader : null;
  }

  get hostPresent(): boolean {
    return this.here.people.some((player) => player.name === this.host?.name);
  }

  get exploring(): boolean {
    if (this.leading) return false;
    if (!this.liveLeader) return true;
    return this.#mode ? this.#mode === "explore" : !this.hostPresent;
  }

  explore(): void {
    if (!this.leading) this.#mode = "explore";
  }

  followLive(): void {
    if (this.leading || !this.liveLeader) return;
    this.#mode = this.hostPresent ? null : "live";
    this.#showLive();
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
    if (!this.leading) return this.explore();
    this.#liveAt = this.#here();
    this.#send({ type: "show", at: this.#liveAt });
  }

  edited(note: boolean): void {
    clearTimeout(this.#noteWaiting);
    if (note) this.#noteWaiting = setTimeout(() => this.#sendNote(), NOTE_PAUSE_MS);
    else this.#sendTree();
  }

  // ---- What this page's player does ----

  /** Says something in the review's chat, at the node shown. */
  say(text: string): void {
    const board = this.board;
    if (board) this.#send({ type: "say", text, at: this.#here(), moves: moveNumber(board.current) });
  }

  /** Shows the remark's position locally in Explore, or to everyone when leading. */
  goTo(remark: Remark): void {
    const board = this.board;
    if (board) board.show(nodeAt(board.tree.root, remark.at));
  }

  /** Asks whoever leads, and the host, to be handed the lead, to show something. */
  askToShow(): void {
    this.asked = true;
    this.#send({ type: "askToShow" });
  }

  /** Hands the lead to someone here, by name, and lets go of their asking. */
  handLead(to: string): void {
    this.asking = this.asking.filter((name) => name !== to);
    this.#send({ type: "handLead", to });
  }

  /** Lets go of someone's asking to show something, without handing them the lead. */
  notNow(name: string): void {
    this.asking = this.asking.filter((asker) => asker !== name);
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

  /** A variation can change places when a sibling is deleted. Check the board as well as its path. */
  positionQuery(): string {
    const node = this.board!.current;
    return new URLSearchParams({ at: pathTo(node).join(".") || "start", board: this.#fingerprint(node) }).toString();
  }

  #fingerprint(node: TreeNode): string {
    // SGF groups setup stones by colour. Their insertion order can differ on two pages.
    const position = node.state.position;
    const stones = [...position.stones].sort((a, b) => a.x - b.x || a.y - b.y);
    return this.#rules.fingerprint({ ...position, stones });
  }

  makePublic(): void {
    this.#send({ type: "makePublic" });
  }

  makeUnlisted(): void {
    this.#send({ type: "makeUnlisted" });
  }

  delete(): void {
    this.#send({ type: "delete" });
  }

  /** Starts a review of this player's own from this one as it stands, at the node shown, and goes to it. */
  newReviewFromHere(): void {
    const board = this.board;
    if (!board) return;
    this.#send({ type: "newReview", tree: board.reviewRecord(), at: this.#here(), moves: moveNumber(board.current) });
  }

  // ---- What the server says ----

  #receive(message: ToReview): void {
    switch (message.type) {
      case "review":
        return this.#start(message);
      case "changed":
      case "tree":
      case "shown":
        if (message.type !== "shown" && !this.#take(message.tree)) return;
        this.#liveAt = message.at;
        if (!this.exploring && !this.leading) this.#showLive();
        return;
      case "here":
        return this.#heard(message.here);
      case "asked":
        this.asking = [...this.asking.filter((name) => name !== message.name), message.name];
        return;
      case "said":
        this.chat = [...this.chat, message.remark];
        return;
      case "renamed":
        this.title = message.title;
        return;
      case "madePublic":
      case "madeUnlisted":
        this.public = message.type === "madePublic";
        this.unlisted = !this.public;
        return;
      case "opened":
        return this.#options.opened(message.review);
      case "deleted":
        // What's on the board stays, and it's this page's own now.
        this.deleted = true;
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
    this.unlisted = review.unlisted;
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
    this.#liveAt = review.at;
    this.#heard(review.here);
    if (stillLeads) return this.#sendTree();
    if (first || !this.exploring) this.#showLive();
    if (first && !this.leading && this.#options.at) {
      const node = nodeAt(this.board!.tree.root, this.#options.at);
      if (node && (!this.#options.fingerprint || this.#fingerprint(node) === this.#options.fingerprint)) {
        this.explore();
        this.board!.follow(node);
      } else {
        this.notice = { text: "That link no longer matches a position in the review." };
      }
    }
  }

  /** Takes in the review's tree. False if it can't be read, which stops the page. */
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

  #showLive(): void {
    const board = this.board;
    if (board) board.follow(nodeAt(board.tree.root, this.#liveAt) ?? board.tree.root);
  }

  /**
   * Takes in who's here and who leads, and lets go of the asking of anyone gone, or leading now. The
   * lead come to this page's player from someone else, the board says so.
   */
  #heard(here: Here): void {
    const was = this.here.leader;
    const exploring = this.exploring;
    if (here.leader !== was) this.asked = false;
    if (was && was !== here.leader && here.leader === this.you?.name) this.notice = { text: "You lead" };
    this.here = here;
    const present = new Set(here.people.map((person) => person.name));
    if (this.leading || (this.#mode === "live" && (!this.liveLeader || this.hostPresent))) {
      this.#mode = null;
    }
    if (exploring && !this.exploring) this.#showLive();
    this.asking = this.asking.filter((name) => present.has(name) && name !== here.leader);
  }

  /** Sends the whole tree, and where this board is in it, as the leader's: any note waiting goes with it. */
  #sendTree(): void {
    const board = this.board;
    if (!board || !this.leading) return;
    clearTimeout(this.#noteWaiting);
    this.#noteWaiting = undefined;
    this.#liveAt = this.#here();
    this.#send({ type: "change", tree: board.reviewRecord(), at: this.#liveAt });
  }

  /** Sends a note that's waiting, if there is one. */
  #sendNote(): void {
    if (this.#noteWaiting === undefined) return;
    this.#sendTree();
  }

  /** Where this board is, including a local step in Explore. */
  #here(): NodePath {
    return pathTo(this.board!.current);
  }

  #send(message: FromReview): void {
    this.#socket?.send(message);
  }

  #stop(text: string, reload: boolean): void {
    this.stopped = { text, reload };
    this.#socket?.close();
  }
}
