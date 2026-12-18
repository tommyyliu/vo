// The problems, the set called Simple Life and Death: boards set up in the analysis page and saved as
// one SGF file (./problems.sgf), each a line from its start, the first node of which sets the board up
// and says what to do. That note is the problem's task; a question carries its answer in brackets
// after it ("Is this alive? [It is.]"), kept back until it's asked for. Nothing judges the moves yet:
// a problem is a board to try things on, either side in turn (./freePlay.svelte.ts).

import { applySetup } from "../board/setup";
import type { Position } from "../board/rules";
import { readRecord } from "../analysis/sgf";
import set from "./problems.sgf?raw";

/** What the set is called, wherever it's named. */
export const SET_NAME = "Simple Life and Death";

export interface Problem {
  /** What to do, as its note says it: "Black to kill", or a question. */
  readonly task: string;
  /** A question's answer, from the brackets after it. */
  readonly answer: string | null;
  /** The board it starts on, the side to play first to play. */
  readonly start: Position;
}

/** A problem's note read as its task, and a question's answer when it gives one in brackets. */
export function taskOf(note: string): { task: string; answer: string | null } {
  const question = /^(.*\?)\s*\[(.*)\]\s*$/s.exec(note.trim());
  return question ? { task: question[1]!.trim(), answer: question[2]!.trim() } : { task: note.trim(), answer: null };
}

/** The problems in an SGF file: each line from its start that sets up a board and says what to do. */
export function readProblems(text: string): Problem[] {
  const record = readRecord(text);
  return record.children.map((node, i) => {
    if (node.action.kind !== "setup") throw new Error(`Problem ${i + 1} doesn't start by setting up the board`);
    if (!node.comment.trim()) throw new Error(`Problem ${i + 1}'s note doesn't say what to do`);
    return { ...taskOf(node.comment), start: applySetup(record.position, node.action.edit) };
  });
}

export const PROBLEMS: readonly Problem[] = readProblems(set);
