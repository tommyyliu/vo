// An analysis with the rules stood in for (../board/standInRules.ts), which refuse one point. See
// ./analysisBoard.svelte.ts.

import { describe, expect, it } from "vitest";
import type { Color, Move } from "../board/rules";
import { standInRules } from "../board/standInRules";
import type { GameRecord } from "../live/wire";
import { AnalysisBoard, type SetupTool } from "./analysisBoard.svelte";
import { SgfError } from "./sgf";
import { everyNode, moveNumber } from "./tree.svelte";

const at = (x: number): Move => ({ kind: "place", x, y: 0.5 });
const PASS: Move = { kind: "pass" };
/** Where on the board's middle row the stand-in rules refuse a stone. */
const ILLEGAL_X = 0.99;
const ILLEGAL = at(ILLEGAL_X);
const rules = standInRules(ILLEGAL_X);
/** How many positions in the analysis have something said about them. */
const commented = (board: AnalysisBoard) => [...everyNode(board.tree.root)].filter((node) => node.comment.trim()).length;
/** A move node's action: `move`, played by `color`. */
const moved = (color: Color, move: Move) => ({ kind: "move", move: { ...move, color } });

const empty = () => AnalysisBoard.empty(rules, 1 / 18, 0.09);

/** A finished game between two guests, with these moves. */
function record(moves: Move[]): GameRecord {
  return {
    black: { name: "Odd Otter", guest: true },
    white: { name: "Bold Bee", guest: true },
    size: 9,
    radius: 1 / 18,
    komi: 0.09,
    moves,
    result: { endedBy: "resignation", winner: "W", margin: null },
    ratings: null,
    dead: [],
  };
}

describe("AnalysisBoard", () => {
  it("plays from the move shown, and steps about the tree", () => {
    const board = empty();
    expect(board.untouched).toBe(true);
    board.play(at(0.1));
    board.play(at(0.2));
    board.back();
    board.play(at(0.3));
    expect(board.untouched).toBe(false);
    expect(board.current.action).toEqual(moved("W", at(0.3)));
    board.beside(-1);
    expect(board.current.action).toEqual(moved("W", at(0.2)));
    board.toStart();
    expect(board.current).toBe(board.tree.root);
    board.toEnd();
    expect(board.current.action).toEqual(moved("W", at(0.2)));
    board.on();
    expect(board.current.action, "nothing after the end").toEqual(moved("W", at(0.2)));
  });

  it("walks a number of moves along the line shown, as far as it goes", () => {
    const board = AnalysisBoard.ofGame(rules, "7", record([0.1, 0.2, 0.3, 0.4].map(at)));
    board.walk(-3);
    expect(moveNumber(board.current)).toBe(1);
    board.walk(-10);
    expect(board.current).toBe(board.tree.root);
    board.walk(10);
    expect(moveNumber(board.current)).toBe(4);
  });

  it("counts the main line's moves and the lines tried off it", () => {
    const board = AnalysisBoard.ofGame(rules, "7", record([at(0.1), at(0.2), at(0.3)]));
    expect([board.mainLineMoves, board.linesTried]).toEqual([3, 0]);
    board.walk(-2);
    board.play(at(0.5));
    board.play(at(0.6));
    board.back();
    board.play(at(0.7));
    expect([board.mainLineMoves, board.linesTried]).toEqual([3, 2]);
  });

  it("refuses what the rules refuse, and counts only what changed it", () => {
    const board = empty();
    expect(board.play(ILLEGAL)).toBe(false);
    expect(board.changed).toBe(false);
    expect(board.play(PASS)).toBe(true);
    expect(board.changed).toBe(true);
    expect(board.mainLineMoves).toBe(1);
  });

  it("deletes a move, with everything after it, but never the start", () => {
    const board = empty();
    expect(board.canDelete).toBe(false);
    board.play(at(0.1));
    board.play(at(0.2));
    board.back();
    expect(board.after, "the one move after it").toBe(1);
    board.deleteFromHere();
    expect(board.current).toBe(board.tree.root);
    expect(board.untouched).toBe(true);
  });

  it("opens a finished game at its last move, whose own moves stay put", () => {
    const board = AnalysisBoard.ofGame(rules, "7", record([at(0.1), at(0.2)]));
    expect(board.current.action).toEqual(moved("W", at(0.2)));
    expect(board.canDelete).toBe(false);
    board.back();
    board.play(at(0.3));
    expect(board.canDelete, "a variation off the game can go").toBe(true);
    expect(() => AnalysisBoard.ofGame(rules, "8", record([ILLEGAL]))).toThrow(/doesn't replay/);
  });

  it("keeps what's said about a position", () => {
    const board = empty();
    board.play(at(0.1));
    board.comment("Black takes the middle.");
    expect(board.current.comment).toBe("Black takes the middle.");
    expect(board.changed).toBe(true);
  });

  it("keeps root and branch setups, the side to move, and the move number across a round trip", () => {
    const text = "(;GM[VGO]RA[0.05]AB[0.15,0.5][0.35,0.5]PL[W];W[];AW[0.15,0.5]AE[0.35,0.5]PL[W]C[Setup];W[0.8,0.5])";
    const { board, problems } = AnalysisBoard.ofFile(rules, "setup.sgf", text);
    expect(problems).toEqual([]);
    expect(moveNumber(board.current)).toBe(2);
    expect(board.current.state.last?.move.color).toBe("W");
    board.back();
    expect(board.current.state.position.passes).toBe(0);
    expect(board.current.state.position.stones).toEqual([{ x: 0.15, y: 0.5, c: "W" }]);
    expect(board.current.comment).toBe("Setup");
    const saved = board.sgf().text;
    expect(saved).toContain("AB[0.15,0.5][0.35,0.5]PL[W];W[];AW[0.15,0.5]AE[0.35,0.5]PL[W]C[Setup];W[0.8,0.5]");
    expect(AnalysisBoard.ofFile(rules, "setup.sgf", saved).board.sgf().text).toBe(saved);
  });

  it("writes the stones agreed dead at the game's last move, and nowhere else", () => {
    const pass: Move = { kind: "pass" };
    const board = AnalysisBoard.ofGame(rules, "7", { ...record([at(0.1), at(0.2), pass, pass]), dead: [0] });
    const saved = board.sgf().text;
    expect(saved).toContain(";B[0.1,0.5];W[0.2,0.5];B[];W[]VD[0.1,0.5]");
    expect(saved.match(/VD\[/g)).toHaveLength(1);
    expect(AnalysisBoard.ofGame(rules, "7", record([at(0.1)])).sgf().text).not.toContain("VD[");
  });

  it("shows a file's stones agreed dead crossed at the node they're noted on, and saves them again", () => {
    const text = "(;GM[VO]RA[0.05];B[0.1,0.5];W[0.2,0.5];B[];W[]VD[0.2,0.5])";
    const { board, problems } = AnalysisBoard.ofFile(rules, "dead.sgf", text);
    expect(problems).toEqual([]);
    // Drawing them takes the real rules: e2e/analysis.mjs sees them crossed.
    expect(board.markedAt(board.current.parent!)).toBeNull();
    expect(board.sgf().text).toContain(";W[]VD[0.2,0.5])");

    const astray = AnalysisBoard.ofFile(rules, "astray.sgf", "(;GM[VO]RA[0.05];B[0.1,0.5];W[]VD[0.3,0.5])");
    expect(astray.problems).toEqual(["Some of the stones it marks dead aren't on its board, so none are shown dead."]);
    expect(astray.board.markedAt(astray.board.current)).toBeNull();
    expect(astray.board.sgf().text).not.toContain("VD[");
  });

  it("opens a review with no game from its tree alone, and keeps what the tree says", () => {
    const tree = "(;GM[VO]RA[0.05]KM[0.09]PB[Ann]PW[Ben]RE[B+0.5];B[0.1,0.5];W[0.2,0.5];B[];W[]VD[0.2,0.5])";
    const board = AnalysisBoard.ofReview(rules, "k", null, null, tree);
    expect(moveNumber(board.current), "shown at the end of its main line").toBe(4);
    expect(board.canDelete, "none of its moves are a game's own").toBe(true);
    expect(board.info).toEqual({ black: "Ann", white: "Ben", result: "B+0.5" });
    expect(board.deadAt(board.current)).toEqual([1]);
    const kept = board.reviewRecord();
    expect(kept).toContain("PB[Ann]PW[Ben]RE[B+0.5]");
    expect(kept, "the stones agreed dead stay in the tree it keeps").toContain(";W[]VD[0.2,0.5])");
    expect(() => AnalysisBoard.ofReview(rules, "k", null, null, null)).toThrow(SgfError);
  });

  it("is kept as a review with its tree, at the node shown, titled for who played if it says", () => {
    const board = empty();
    board.play(at(0.1));
    board.play(at(0.2));
    board.back();
    const kept = board.toReview(board.reviewTitle("Analysis"));
    expect(kept.title).toBe("Analysis");
    expect(kept.at).toEqual([0]);
    expect(kept.tree).toContain(";B[0.1,0.5];W[0.2,0.5]");
    const { board: file } = AnalysisBoard.ofFile(rules, "x.sgf", "(;GM[VO]RA[0.05]PB[Ann]PW[Ben];B[0.1,0.5])");
    expect(file.reviewTitle("x")).toBe("Ann vs Ben");
  });

  it("deletes what's said along with the moves", () => {
    const board = empty();
    board.play(at(0.1));
    board.comment("First");
    board.play(at(0.2));
    board.comment("Second");
    board.back();
    board.deleteFromHere();
    expect(commented(board)).toBe(0);
  });

  it("writes a game's review as SGF, with its players and result, under the game's name", () => {
    const board = AnalysisBoard.ofGame(rules, "7", record([at(0.1)]));
    const { name, text } = board.sgf();
    expect(name).toBe("vo-game-7.sgf");
    expect(text).toContain("PB[Odd Otter]PW[Bold Bee]RE[W+R]");
    expect(empty().sgf().name).toBe("vo-analysis.sgf");
  });

  it("opens a file at the end of its main line, with its comments, and says what didn't open", () => {
    const text = "(;GM[VO]RA[0.05]C[The start.];B[0.1,0.5]C[First.](;W[0.99,0.5])(;W[0.2,0.5]))";
    const { board, problems } = AnalysisBoard.ofFile(rules, "mine.sgf", text);
    expect(problems).toEqual(["Move 2 can't be played there: its line stops before it."]);
    expect(board.current.action).toEqual(moved("W", at(0.2)));
    expect(commented(board)).toBe(2);
    expect(board.canDelete, "a file's moves aren't a game's").toBe(true);
    expect(board.changed).toBe(false);
    expect(board.sgf().name).toBe("mine.sgf");
    expect(() => AnalysisBoard.ofFile(rules, "go.sgf", "(;GM[1])")).toThrow(SgfError);
  });
  describe("setting the board up", () => {
    /** Presses with `tool` at (x, 0.5) on the board shown, as the page does. */
    const press = (board: AnalysisBoard, tool: SetupTool, x: number) => {
      const pressed = board.setupPress(tool, { x, y: 0.5 });
      if (pressed && !("refused" in pressed)) board.setUp(pressed.edit);
      return pressed;
    };
    const stones = (board: AnalysisBoard) => board.current.state.position.stones;

    it("keeps every change made in a row in one setup node after the move shown", () => {
      const board = empty();
      board.play(at(0.1));
      const move = board.current;
      press(board, "B", 0.3);
      press(board, "W", 0.6);
      board.setTurn("B");
      expect(move.children).toHaveLength(1);
      expect(board.current.parent).toBe(move);
      expect(board.current.action).toEqual({
        kind: "setup",
        edit: { add: [{ x: 0.3, y: 0.5, c: "B" }, { x: 0.6, y: 0.5, c: "W" }], remove: [], toMove: "B" },
      });
      expect(stones(board)).toHaveLength(3);
      expect(moveNumber(board.current), "a setup isn't a move").toBe(1);
      expect(board.changed).toBe(true);
    });

    it("turns a stone over with the other side, and takes it off with its own or the eraser", () => {
      const board = empty();
      board.play(at(0.1));
      board.play(at(0.2));
      press(board, "B", 0.2);
      expect(stones(board).find((s) => s.x === 0.2)?.c, "turned over").toBe("B");
      press(board, "W", 0.1);
      press(board, "W", 0.1);
      expect(stones(board).some((s) => s.x === 0.1), "turned over, then taken off").toBe(false);
      expect(board.setupPress("erase", { x: 0.8, y: 0.5 }), "nothing to erase").toBeNull();
      if (board.current.action?.kind !== "setup") throw new Error("not a setup");
      expect(board.current.action.edit).toEqual({ add: [{ x: 0.2, y: 0.5, c: "B" }], remove: [{ x: 0.1, y: 0.5 }], toMove: "B" });
    });

    it("goes away once put back as it was, and starts again after a move played from it", () => {
      const board = empty();
      board.play(at(0.1));
      const move = board.current;
      press(board, "W", 0.4);
      press(board, "erase", 0.4);
      expect(board.current).toBe(move);
      expect(move.children).toHaveLength(0);
      press(board, "W", 0.4);
      const setup = board.current;
      board.play(at(0.5));
      press(board, "B", 0.7);
      expect(board.current.parent?.parent, "a new setup after the move").toBe(setup);
    });

    it("is written to SGF and read back exactly as it was made, whose turn it is included", () => {
      const board = empty();
      press(board, "B", 0.3);
      board.play(at(0.6));
      const { board: read } = AnalysisBoard.ofFile(rules, "set.sgf", board.sgf().text);
      expect(read.current.state.position.stones).toEqual(board.current.state.position.stones);
      expect(read.current.parent?.action).toEqual(board.current.parent?.action);
    });

    it("stays as a note when put back as it was with something said of it", () => {
      const board = empty();
      board.play(at(0.1));
      press(board, "W", 0.4);
      board.comment("worth a look");
      press(board, "erase", 0.4);
      expect(board.current.action).toEqual({ kind: "note" });
      expect(board.current.comment).toBe("worth a look");
      board.setTurn("W");
      expect(board.current.action?.kind, "a turn set the way it was changes nothing").toBe("note");
      board.setTurn("B");
      expect(board.current.parent?.action, "a new setup after the note").toEqual({ kind: "note" });
    });

    it("does nothing on a board that follows someone else's", () => {
      const board = AnalysisBoard.ofReview(rules, "k", 1, record([at(0.1)]), null);
      board.share({ leading: false, exploring: false, moved() {}, edited() {} });
      expect(board.setupPress("B", { x: 0.3, y: 0.5 })).toBeNull();
      board.setTurn("B");
      expect(board.current.children).toHaveLength(0);
    });
  });
});
