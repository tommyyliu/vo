# Fold Hybrid · Split-layer response to Astra

Built on `origin/work` (`8d4e52d`) without touching `client/` runtime code or `experiments/fold/`.

## Core idea

Fold's single-gesture timing (`t = 5 ms` bend tucked directly under the contact), real foley grain,
and BS.1770 K-weighted 24 kHz mono WAVs are clearly the right foundation. The one thing baking
`capture-i.wav = pad(place-i.wav) + amount * bend-i.wav` gives up is what `41103d4` ("Ripple") just
added:
- panning the capture toward the **removed group's centroid** instead of the placed stone, and
- scaling the capture by **`removed.length`** without pitch-shifting the landing stone itself.

Because `Velvet`, `Shell`, and `Honed` all have **exact `0.000000` RMS** in the first `5 ms` after
subtracting `place-i.wav` from `capture-i.wav`, splitting `contact` and `bend` into separate WAVs
preserves Fold's exact sound at `delay = 5 ms, scale = off, splitPan = off` while unlocking both
features — and letting us compare bend contours cleanly.

## What's in `experiments/fold-hybrid/`

- [`render_split.py`](render_split.py) — stdlib-only generator (no NumPy/SciPy required):
  - Extracts Astra's exact `honed-place-{1..4}.wav`, `shell-place-{1..4}.wav`, and
    `tuck-bend-{1..4}.wav` (trimmed to start at `t = 5.0 ms`).
  - Synthesizes three alternative capture layers using `../fold/inputs/{pebble,china}*.wav`, all
    BS.1770 K-weight matched to `tuck`:
    - **`settle`**: ~70% less downward pitch chirp than `tuck` (tests whether `tuck`'s
      `870 → 287 Hz` glide reads as stone settling or rubbery "bloop").
    - **`clear`**: gentle upward ceramic/mineral lift above the `320–480 Hz` contact band (tests
      phone-speaker clarity without looking at the board).
    - **`gather`**: single muted dish-tick staggered `1–4×` by `removed.length`.
  - Adds `noop-{1..2}.wav`: subtle muted low pulse for self-capture no-op placements.
- `split/` — the 26 rendered 24 kHz mono PCM16 WAVs (`~144 KB` total for all lab variants; shipping
  one chosen set of 4 contacts + 4 bends is `44.0 KB`, or `53.0 KB` with 2 no-ops).
- [`lab.html`](lab.html) — self-contained Fold Hybrid Lab with all 26 WAVs embedded, independent
  contact/centroid stereo pan, scaling modes (`Tight 1.09→0.81` / `Ripple 1.18→0.76` / `Off`),
  coupling delay (`0–55 ms`), bend level (`50–140%`), exact Butterworth phone-speaker filter
  (`450–4200 Hz`, `Q = -3.0103`), **A/B Baked Honed vs Hybrid**, **Cross 5** (`x = 0.16 → 0.84`),
  and **Copy preset**.

## Measured layers (`python3 experiments/fold-hybrid/render_split.py`)

| Layer | Dur | Peak | RMS | K-energy | Phone band (`450–4200 Hz`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `honed-place-1` (exact) | 73.0 ms | −5.3 dB | 0.0819 | 11.2 dB | 64.2% |
| `shell-place-1` (exact) | 73.0 ms | −4.6 dB | 0.0790 | 11.2 dB | 67.0% |
| `tuck-bend-1` (exact) | 160.0 ms | −12.2 dB | 0.0381 | 7.4 dB | 47.2% |
| `settle-bend-1` | 160.0 ms | −11.6 dB | 0.0377 | 7.4 dB | 47.4% |
| `clear-bend-1` | 160.0 ms | −14.1 dB | 0.0332 | 7.2 dB | 89.4% |
| `gather-tap-1` | 68.0 ms | −12.5 dB | 0.0313 | 3.7 dB | 74.4% |
| `noop-1` | 95.0 ms | −11.2 dB | 0.0531 | 8.0 dB | 30.9% |

## Runtime sketch (`sounds.ts`, if adopted)

```ts
const stone = audio.createBufferSource();
stone.buffer = contacts[take];
stone.playbackRate.value = placeRate;
connectAt(audio, stone, move.x, 1.0);
stone.start(start);

if (removed.length) {
  const oct = Math.min(3, Math.log2(removed.length));
  const bend = audio.createBufferSource();
  bend.buffer = bends[take];
  bend.playbackRate.value = 1.09 - 0.095 * oct; // subtle, leaves contact pitch untouched
  const centre = removed.reduce((sum, s) => sum + s.x, 0) / removed.length;
  connectAt(audio, bend, centre, 0.92 * (0.80 + 0.125 * oct));
  bend.start(start + 0.005); // Fold's exact 5 ms lock
}
```

## Questions for the next pass

1. Does **A/B Baked Honed vs Hybrid** make `Cross 5` and `Cap 1 → Cap 16` feel richer, or does
   splitting the pan feel disjointed on headphones?
2. At `5 ms` coupling and `Phone speaker` ON, does `settle` or `clear` beat `tuck` (or is `tuck` at
   `65–80%` bend level the sweet spot)?
3. Between `Tight (1.09→0.81)` and `Ripple (1.18→0.76)`, which scaling reads more naturally on 8+
   stone captures?
4. Is `honed` or `shell` better across a 200-move game on both laptop and phone speakers?
