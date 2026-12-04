// Downloading an analysis as an SGF file, as a browser saves a file a page made.

import type { AnalysisBoard } from "./analysisBoard.svelte";

/** Downloads the whole tree as an SGF file. */
export function download(board: AnalysisBoard): void {
  const { name, text } = board.sgf();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/x-go-sgf" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href));
}
