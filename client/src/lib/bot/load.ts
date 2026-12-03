// Loading the bot, in its worker: vgo's engine (its bundle), onnxruntime-web, which runs the network,
// and the network itself, the model. All of them come from /bot/<tag>/, where the build puts the files
// ./release.json pins (scripts/fetch-bot.mjs), and are imported by address when the bot loads, out of
// the bundler's sight: they aren't the app's code, and vgo's bundle holds a `new URL(…, import.meta.url)`
// that Vite would try to resolve at build time.

import type { Position } from "../board/rules";
import { download, type Progress, type Wanted } from "./download";
import release from "./release.json";
import type { Budget } from "./wire";

/** The files this loader reads, by their roles in release.json. onnxruntime fetches its glue itself. */
const ROLES = ["bundle", "model", "onnxruntime", "onnxruntime-wasm"] as const;

/** Where each is served, and its size, found when this module loads, so a role release.json lacks fails at once. */
export const SERVED = Object.fromEntries(
  ROLES.map((role) => {
    const file = release.files.find((f) => f.role === role);
    if (!file) throw new Error(`release.json names no ${role}`);
    return [role, { address: `/bot/${release.tag}/${file.name}`, size: file.size }];
  })
) as Record<(typeof ROLES)[number], Wanted>;

/** A move as vgo's bundle gives it, with the moves its search weighed. */
export interface Chosen {
  readonly pass: boolean;
  readonly x?: number;
  readonly y?: number;
  /** Each move weighed, a pass without a point, with its value from Black's side whoever is to move. */
  readonly candidates?: readonly { readonly x?: number | null; readonly y?: number | null; readonly value: number }[];
}

/** vgo's engine, loaded: it answers one question, the move for this position on this budget. */
export interface Engine {
  chooseMove(position: Position, options: Budget & { signal?: AbortSignal; includeCandidates?: boolean }): Promise<Chosen>;
}

/** Loads the engine, saying how the download goes. Passed in, so the worker can be tested without one. */
export type Loader = (progress: Progress) => Promise<Engine>;

interface Bundle {
  createBot(options: { ort: Onnxruntime; modelBuffer: Uint8Array }): Promise<Engine>;
}
interface Onnxruntime {
  env: { wasm: { wasmBinary?: Uint8Array } };
}

export const loadEngine: Loader = async (progress) => {
  const [bundle, ort, [model, wasm]] = await Promise.all([
    import(/* @vite-ignore */ SERVED.bundle.address) as Promise<Bundle>,
    import(/* @vite-ignore */ SERVED.onnxruntime.address) as Promise<Onnxruntime>,
    // The two large files, about 39 MB of the 40.
    download([SERVED.model, SERVED["onnxruntime-wasm"]], progress),
  ]);
  // Given its WebAssembly as bytes, onnxruntime doesn't fetch it again.
  ort.env.wasm.wasmBinary = wasm;
  // The engine's settings are left at the bundle's defaults: the bundle and the model are one release,
  // made to go together.
  return bundle.createBot({ ort, modelBuffer: model });
};
