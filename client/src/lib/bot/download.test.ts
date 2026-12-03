// Files fetched together, with their progress (./download.ts), from a stand-in for the network.

import { afterEach, describe, expect, it, vi } from "vitest";
import { download } from "./download";

/** A response sending `chunks` one by one, as `status`. */
function sent(chunks: number[][], status = 200): Response {
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      for (const chunk of chunks) stream.enqueue(new Uint8Array(chunk));
      stream.close();
    },
  });
  return new Response(body, { status });
}

/** The network: each address answers with its response. */
const serve = (answers: Record<string, () => Response>) =>
  vi.stubGlobal("fetch", async (address: string) => answers[address]());

const A = { address: "/a", size: 3 };
const B = { address: "/b", size: 4 };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("download", () => {
  it("gives each file whole, in the order asked for", async () => {
    serve({ "/a": () => sent([[1, 2], [3]]), "/b": () => sent([[4], [5, 6, 7]]) });
    const files = await download([A, B], () => {});
    expect(files.map((f) => [...f])).toEqual([[1, 2, 3], [4, 5, 6, 7]]);
  });

  it("tells the bytes so far of both files together, out of their sizes as given", async () => {
    // As a compressing server would: it says nothing of the files' sizes as they arrive.
    serve({ "/a": () => sent([[1, 2], [3]]), "/b": () => sent([[4], [5, 6, 7]]) });
    const told: [number, number][] = [];
    await download([A, B], (loaded, total) => told.push([loaded, total]));
    expect(told.map(([, total]) => total)).toEqual([7, 7, 7, 7]);
    expect(told.map(([loaded]) => loaded)).toEqual([...told.map(([loaded]) => loaded)].sort((x, y) => x - y));
    expect(told.at(-1)).toEqual([7, 7]);
  });

  it("fails when a file can't be had", async () => {
    serve({ "/a": () => sent([[1]]), "/b": () => sent([], 404) });
    await expect(download([A, B], () => {})).rejects.toThrow("couldn't load /b (404)");
  });
});
