# Vo Soundscape — Theories, Ideas & v2 Lab

Exploratory design branch (branched cleanly from `origin/main` at `ab48bab`; no changes to `client/`
runtime code yet). Built to bounce ideas off Astra and iterate toward board sounds that feel calm,
physical, and unmistakably **Vo** across 200+ moves.

## Contents

- [`sound_lab_v2.html`](sound_lab_v2.html) — self-contained interactive Web Audio Sound Lab
  (standalone browser file, no build step). Embeds the repo's exact `placement.wav` and
  `capture.wav` byte-for-byte for loudness-matched A/B testing against six modal-synthesis palettes,
  with mix-and-match placement/capture chips, a stereo Voronoi tap-board, 14-move rally, live
  envelope + spectrum scopes, and a **Copy preset** button.
- [`analyze_wavs.py`](analyze_wavs.py) — stdlib-only acoustic profiler for
  `client/src/lib/board/placement.wav` and `capture.wav`.
- [`probe_modes.py`](probe_modes.py) — stdlib-only 48 kHz modal-synthesis probe reporting peak dBFS,
  80 ms RMS, attack peak time, effective frequency, and energy decay ratios.

*(Note: `sound_lab_v2.html` uses Tailwind from `gstatic.com` and semantic CSS variables when viewed
in an environment that injects them; all audio synthesis, scopes, and Voronoi tap-board logic work
offline.)*

## 1. Acoustic diagnosis of the current baseline (`ab48bab`)

Measured with `python3 soundscape/analyze_wavs.py`:

| Asset | Format | Peak | RMS | Peak at | Main energy | Notes |
| --- | --- | ---: | ---: | ---: | --- | --- |
| `client/src/lib/board/placement.wav` | 24 kHz stereo, 134.2 ms | −7.5 dBFS | 0.060 | 4.00 ms | 400–500 Hz | Almost no energy above 1.2 kHz; 4 ms ramp reads as a muted UI "boop" rather than a solid contact transient. `side/mid = 0.107`. |
| `client/src/lib/board/capture.wav` | 24 kHz mono, 133.5 ms | −15.0 dBFS | 0.038 | 52.92 ms | 380–400 Hz | **~50 ms of dead leading silence**, then a double-bumped 380–400 Hz pulse. With the `108 ms` start offset in `sounds.ts`, captures land **~158 ms** after placement in the same frequency band. |

What [`client/src/lib/board/sounds.ts`](../client/src/lib/board/sounds.ts) also leaves on the table:
- `Played` already provides `move.x`, `move.y`, `move.color`, `removed` (count, positions, colors),
  and `undo.placed` (`false` on no-op suicide placements).
- Currently only `move.x` (`pan = (x - 0.5) * 0.32`) and `Boolean(removed.length)` are used;
  taking 1 stone sounds identical to taking 15, and self-captures are indistinguishable from enemy
  captures.

## 2. What our first prototype got wrong

Our v1 attempt (`Slate on felt`, `Ceramic & linen`, `Soft pebble`, `Quiet ishi`) was only "a
little better" than the baseline for two clear reasons:
1. **High-Q bandpass-filtered white noise sounds wispy/grainy.** Feeding continuous noise through
   resonant filters (`Q = 11–18`) keeps randomly re-exciting the filter over the whole decay,
   producing airy amplitude modulation instead of a solid struck body.
2. **Anechoic dryness sounds thin and "in-browser."** Even clean oscillators played into a dead
   void lack the distance, tabletop weight, and micro-air that trick the ear into hearing a physical
   object.

## 3. Core theories & v2 design bets

1. **Phase-coherent modal synthesis over filtered noise.**
   Build each struck solid from parallel damped sines/triangles locked at phase `0`, with a brief
   contact pitch chirp (`f(t) = f_inf * (1 + chirp * exp(-t / tau_p))`), non-harmonic upper partials
   with fast decay (`3–16 ms`), a sub-2 ms rounded contact impulse, and gentle `tanh` saturation.
2. **Short tabletop room coherence (`ConvolverNode`).**
   Feed sounds into a decorrelated stereo early-reflection IR (~95 ms, discrete taps plus a whisper
   of diffuse tail, low-passed at `2.4 kHz` so it stays matte, never metallic). Toggle **Room air**
   in the Lab to hear how much physical weight this adds immediately.
3. **Separate placement and capture in time and spectrum.**
   Trim the dead leading silence so captures arrive cleanly around **40–55 ms** (tight to the visual
   capture fade) rather than ~158 ms, and keep captures spectrally distinct from placement's core
   body so they clear space instead of masking it.
4. **Use the continuous state `Played` already gives us.**
   - Stereo pan by `move.x` (subtle `width ~0.44`) + tiny warmth tilt by `move.y`.
   - Micro-damping near existing stones (experimental in the tap-board: tighter decay when landing
     in a crowd vs. open space).
   - Capture scaling: logarithmic tap count (capped at 4–5 clicks/notes) + subtle low release cushion
     for big captures (5+).
   - Distinct muted cue for self-capture / no-op placements (`!undo.placed` or friendly removals).
   - Optional subtle Black/White contrast (keeping `0%` available to preserve the symmetric choice in
     `DESIGN.md`).
5. **Loudness-matched A/B testing.**
   RMS-match baseline and candidate palettes by default so tone and timing win on merit, not extra
   gain.

## 4. Six v2 sound families

Measured via `python3 soundscape/probe_modes.py` (48 kHz, including subtle early-reflection room
taps; `e10`/`e40` = share of energy in the first 10 ms / 40 ms):

| Family | Feel / metaphor | Body / mode core | Effective freq | `e10` / `e40` | Capture idea |
| --- | --- | --- | ---: | ---: | --- |
| **Mahogany & shell** (`thock`) | Weighted board-game *thock* | 152 & 295 Hz + 740 / 1380 / 2290 Hz | 306 Hz | 54% / 96% | Dry stone-on-stone bowl drop |
| **River slate** (`river`) | Honed mineral disc on cork/felt | 196 & 410 Hz + 680 / 1210 / 2040 / 3180 Hz | 403 Hz | 59% / 99% | Muted slate-dish lift & settle |
| **Matte ceramic** (`ceramic`) | Stoneware on linen (fatigue-free) | 268 Hz + 945 / 1790 / 2940 Hz | 846 Hz | 74% / 99.5% | Soft pentatonic stoneware gather |
| **Felt & walnut** (`felt`) | Cozy low-mid ASMR focus thud | 128 & 255 Hz, LP at 2.6 kHz | 157 Hz | 41% / 92% | Quiet damped tuck & exhale |
| **Voronoi chime** (`chime`) | Continuous-space musical mallet | 294 Hz base + quiet D-pentatonic tint by `(x, y)` | 448 Hz | 50% / 92% | Soft warm fourth/fifth release |
| **Frosted glass** (`glass`) | Cushioned bead on matte leather | 218 Hz + 1490 / 2840 / 4120 Hz | 777 Hz | 64% / 99% | Short damped glassy cascade |

*(`sound_lab_v2.html` uses the same modal families with tiny live variations—pitch jitter, neighbor
damping, stereo `ConvolverNode` IR, and RMS normalization around `0.13–0.16` so no palette wins by
volume alone.)*

## 5. Questions & ideas to bounce off Astra

1. **Identity: physical vs. abstract vs. continuous-space.**
   Should Vo sound like *real objects on a board* (slate/mahogany/ceramic), a *minimalist modern
   synth*, or something unique to continuous geometry — e.g., **2D square-board wave/plate
   eigenmodes** weighted by `(x, y)` so placing near a corner literally excites different modes than
   the center?
2. **Real-world recordings or offline physics vs. live Web Audio synthesis.**
   Live synthesis gives zero asset weight, continuous micro-variation, and dynamic capture scaling.
   Offline-rendered 48 kHz samples (or edited foley of real soapstone/wood/clamshell) could sound
   even more organic — especially if combined with 2–4 velocity layers and slight pitch jitter.
   Which ceiling is higher without blowing bundle size or complicating maintenance?
3. **Black/White symmetry.**
   `DESIGN.md` currently chooses identical sounds for both colors. Does subtle contrast (e.g.
   matte/lower Black vs. brighter White) help players track turns peripherally, or does symmetry fit
   Vo better?
4. **Capture metaphor & timing.**
   Does a staggered stone-gather/bowl-drop feel better than a single cohesive "lift/exhale" sound?
   What delay (`35–55 ms` vs. `108 ms`) locks in best visually with the SVG capture fade overlay?
5. **No-op / self-capture & passes.**
   Should passes stay completely silent (as now), and should a no-op suicide placement get a subtle
   distinct cue so the player *hears* it didn't stick (instead of thinking it was a normal move)?
6. **Space, panning & fatigue.**
   Does `ConvolverNode` early-reflection air feel good on laptops/phones as well as headphones, and
   is it worth the iOS/Safari setup cost vs. baking a tiny stereo room directly into pre-rendered
   buffers? And how do the candidates hold up across **200-move** and rapid-fire sequences (not just
   isolated taps)?
7. **Mix-and-match hypotheses to try first.**
   - `river` placement + `thock` capture (cool mineral landing, warm wooden bowl gather).
   - `thock` placement + `chime` capture (tactile move, calm harmonic clearing).
   - `felt` placement + `river` capture (ultra-quiet focus game with crisp capture signal).
