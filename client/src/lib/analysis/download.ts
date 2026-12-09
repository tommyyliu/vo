// Saving a record as an SGF file, as a browser saves a file a page made.

import type { AnalysisBoard } from "./analysisBoard.svelte";

/** Downloads the whole tree as an SGF file. */
export function download(board: AnalysisBoard): void {
  saveFile(board.sgf());
}

/** Saves `text` as an SGF file called `name`, wherever this browser saves downloads. */
export function saveFile({ name, text }: { name: string; text: string }): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/x-go-sgf" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href));
}
