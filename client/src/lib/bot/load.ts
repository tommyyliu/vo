// Loading the bot, in its worker: vgo's engine (its bundle), onnxruntime-web, which runs the network,
// and the network itself, the model. All of them come from /bot/, where the build puts the files
// ./release.json pins (scripts/fetch-bot.mjs), and are imported by address when the bot loads, out of
// the bundler's sight: they aren't the app's code, and vgo's bundle holds a `new URL(…, import.meta.url)`
// that Vite would try to resolve at build time.

import type { Position } from "../board/rules";
import release from "./release.json";
import type { Budget } from "./wire";

/** Where the file with this role is served. */
function served(role: string): string {
  const file = release.files.find((f) => f.role === role);
  if (!file) throw new Error(`release.json has no ${role}`);
  return `/bot/${file.name}`;
}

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

/** Bytes downloaded so far, of a total when the server said it. */
export type Progress = (loaded: number, total: number | null) => void;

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
    import(/* @vite-ignore */ served("bundle")) as Promise<Bundle>,
    import(/* @vite-ignore */ served("onnxruntime")) as Promise<Onnxruntime>,
    // The two large files, about 39 MB of the 40: downloaded here, so the progress is all of them.
    download([served("model"), served("onnxruntime-wasm")], progress),
  ]);
  // Given its WebAssembly as bytes, onnxruntime doesn't fetch it again.
  ort.env.wasm.wasmBinary = wasm;
  // The engine's settings are left at the bundle's defaults: the bundle and the model are one release,
  // made to go together.
  return bundle.createBot({ ort, modelBuffer: model });
};

/**
 * The files at `addresses`, fetched together, saying how far they've got. The total is known when
 * every response says its length, which Vo's server does: it doesn't compress them, so the length is
 * the bytes that arrive.
 */
async function download(addresses: readonly string[], progress: Progress): Promise<Uint8Array[]> {
  const responses = await Promise.all(
    addresses.map(async (address) => {
      const response = await fetch(address);
      if (!response.ok || !response.body) throw new Error(`couldn't load ${address} (${response.status})`);
      return { body: response.body, length: response.headers.get("content-length") };
    })
  );
  const total = responses.every((r) => r.length !== null) ? responses.reduce((sum, r) => sum + Number(r.length), 0) : null;
  let loaded = 0;
  return Promise.all(
    responses.map(async ({ body }) => {
      const chunks: Uint8Array[] = [];
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        progress(loaded, total);
      }
      return joined(chunks);
    })
  );
}

/** The chunks one after another, as one array. */
function joined(chunks: readonly Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}
