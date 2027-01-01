// Sound belongs to a move that was accepted. Listening to the board being
// drawn would also sound previews, history, edits and reconnects.
import type { Played } from "./rules";
import placementUrl from "./placement.wav?url";
import captureUrl from "./capture.wav?url";

let context: AudioContext | undefined;
const buffers = new Map<string, Promise<AudioBuffer>>();
const rates = [1, 0.982, 1.025, 0.997, 0.985, 1.011];
let next = 0;

function load(audio: AudioContext, url: string): Promise<AudioBuffer> {
  const cached = buffers.get(url);
  if (cached) return cached;
  const loading = fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error("Board sound unavailable");
      return response.arrayBuffer();
    })
    .then((bytes) => audio.decodeAudioData(bytes));
  buffers.set(url, loading);
  loading.catch(() => {
    if (buffers.get(url) === loading) buffers.delete(url);
  });
  return loading;
}

/** Called on a user gesture, only when the experiment is enabled. */
export function primeBoardSounds(): void {
  try {
    if (!context) {
      context = new AudioContext({ latencyHint: "interactive" });
      void load(context, placementUrl);
      void load(context, captureUrl);
    }
    if (context.state !== "running") void context.resume().catch(() => {});
  } catch {
    // The board works on devices without Web Audio too.
  }
}

export function silenceBoard(): void {
  const audio = context;
  context = undefined;
  buffers.clear();
  void audio?.close().catch(() => {});
}

function connectAt(audio: AudioContext, source: AudioBufferSourceNode, x: number): void {
  if (!audio.createStereoPanner) {
    source.connect(audio.destination);
    return;
  }
  const pan = audio.createStereoPanner();
  pan.pan.value = (x - 0.5) * 0.6;
  source.connect(pan).connect(audio.destination);
}

/** One soft pulse per placement and a single inward movement for any number taken. */
export async function soundMove({ move, removed }: Played): Promise<void> {
  const audio = context;
  if (!audio || move.kind !== "place" || document.hidden) return;
  const requested = performance.now();
  const rate = rates[next++ % rates.length]!;
  try {
    const [placement, capture] = await Promise.all([
      load(audio, placementUrl),
      removed.length ? load(audio, captureUrl) : null,
    ]);
    // Skip a late download or a move from before a mute, even if enabled again.
    if (context !== audio || document.hidden || audio.state !== "running" || performance.now() - requested > 150) return;
    const start = audio.currentTime;
    const stone = audio.createBufferSource();
    stone.buffer = placement;
    stone.playbackRate.value = rate;
    connectAt(audio, stone, move.x);
    stone.start(start);
    if (capture) {
      const lift = audio.createBufferSource();
      lift.buffer = capture;
      // Lower the pickup with each doubling, capped at eight stones.
      lift.playbackRate.value = 1.18 - 0.14 * Math.min(3, Math.log2(removed.length));
      const centre = removed.reduce((sum, stone) => sum + stone.x, 0) / removed.length;
      connectAt(audio, lift, centre);
      lift.start(start + 0.108);
    }
  } catch {
    // A missing or undecodable sample must never interfere with play.
  }
}
