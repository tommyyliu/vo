// Files fetched together, with their progress (./download.ts), from a stand-in for the network.

import { afterEach, describe, expect, it, vi } from "vitest";
import { download } from "./download";

/** A response sending `chunks` one by one, saying its length unless told not to. */
function sent(chunks: number[][], { length = true, status = 200 } = {}): Response {
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      for (const chunk of chunks) stream.enqueue(new Uint8Array(chunk));
      stream.close();
    },
  });
  const size = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  return new Response(body, { status, headers: length ? { "content-length": String(size) } : {} });
}

/** The network: each address answers with its response. */
const serve = (answers: Record<string, () => Response>) =>
  vi.stubGlobal("fetch", async (address: string) => answers[address]());

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("download", () => {
  it("gives each file whole, in the order asked for", async () => {
    serve({ "/a": () => sent([[1, 2], [3]]), "/b": () => sent([[4], [5, 6, 7]]) });
    const files = await download(["/a", "/b"], () => {});
    expect(files.map((f) => [...f])).toEqual([[1, 2, 3], [4, 5, 6, 7]]);
  });

  it("tells the bytes so far of both files together, out of their lengths together", async () => {
    serve({ "/a": () => sent([[1, 2], [3]]), "/b": () => sent([[4], [5, 6, 7]]) });
    const told: [number, number | null][] = [];
    await download(["/a", "/b"], (loaded, total) => told.push([loaded, total]));
    expect(told.map(([, total]) => total)).toEqual([7, 7, 7, 7]);
    expect(told.map(([loaded]) => loaded)).toEqual([...told.map(([loaded]) => loaded)].sort((x, y) => x - y));
    expect(told.at(-1)).toEqual([7, 7]);
  });

  it("has no total when a server doesn't say a file's length", async () => {
    serve({ "/a": () => sent([[1]]), "/b": () => sent([[2]], { length: false }) });
    const totals: (number | null)[] = [];
    await download(["/a", "/b"], (_, total) => totals.push(total));
    expect(totals).toEqual([null, null]);
  });

  it("fails when a file can't be had", async () => {
    serve({ "/a": () => sent([[1]]), "/b": () => sent([], { status: 404 }) });
    await expect(download(["/a", "/b"], () => {})).rejects.toThrow("couldn't load /b (404)");
  });
});
