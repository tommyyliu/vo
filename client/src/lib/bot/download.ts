// Files fetched together, saying how far they've got: the bot's loader (./load.ts) fetches its two
// large files this way, so the progress a page shows is all of them.

/** Bytes downloaded so far, of the total. */
export type Progress = (loaded: number, total: number) => void;

/** A file to fetch, and its size as it will arrive. */
export interface Wanted {
  readonly address: string;
  readonly size: number;
}

/**
 * The files `wanted`, in order. The progress counts against their sizes as given, not as the server
 * says: a server that compresses a file says how long the compressed file is, while what arrives here
 * is the file itself.
 */
export async function download(wanted: readonly Wanted[], progress: Progress): Promise<Uint8Array[]> {
  const total = wanted.reduce((sum, file) => sum + file.size, 0);
  const bodies = await Promise.all(
    wanted.map(async ({ address }) => {
      const response = await fetch(address);
      if (!response.ok || !response.body) throw new Error(`couldn't load ${address} (${response.status})`);
      return response.body;
    })
  );
  let loaded = 0;
  return Promise.all(
    bodies.map(async (body) => {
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
