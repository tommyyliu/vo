// Files fetched together, saying how far they've got: the bot's loader (./load.ts) fetches its two
// large files this way, so the progress a page shows is all of them.

/** Bytes downloaded so far, of a total when every server said its file's length. */
export type Progress = (loaded: number, total: number | null) => void;

/**
 * The files at `addresses`, in order. The total is the files' lengths together, which is the bytes
 * that arrive while nothing compresses them on the way: Vo's server doesn't.
 */
export async function download(addresses: readonly string[], progress: Progress): Promise<Uint8Array[]> {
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
