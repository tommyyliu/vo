# Board sound lab

These studies run separately from the game. Listen to the MP3s directly or build the two self-contained HTML pages to try moves, captures and different combinations of sounds.

| Preview | What to listen for |
| --- | --- |
| [Stamp study](previews/Stamp-study.mp3) · 10 s | Three recorded stamps, the heavier Stamp at 3.9 s, the shorter Seal at 5.15 s, then eight moves with Seal. |
| [Beach](previews/Beach.mp3) · 8 s | Honed stone followed by Beach at 4 s. Both use the Slate and sand colours. |
| [Palettes](previews/Palettes.mp3) · 24 s | Four seconds each of Slate and sand, Sumi, Riso, Phosphor, Wood and Night. |

## Try another stamp

Start with the **Seal** section of [stamp.py](stamp.py). This is an ink stamp assembled from rubber and mechanical stamp recordings. A wax seal is still an open experiment. Keep Seal available to compare how the new material changes the contact and lift.

1. Add a design in `render()`. For each of four takes, yield a unique name and two mono arrays at 48 kHz, one for the press and one for the lift. The existing designs use `norm(press, LEVEL)` to match placement energy.
2. Add a row with the same name to the stamp list at the top of [lab.js](lab.js). The list controls playback order, the capture menu and the number keys.
3. Run `python stamp.py` and `node build.mjs stamp` here. Open `out/Stamp.html`. Each row plays a placement followed by a capture. Hold the red pad to try the return at different times, then try **8 moves** to check repetition.

A capture plays the press immediately and starts the lift file 5 ms later. Include any further pause inside the lift. The red pad skips that silence when you let go. **Save WAV pair** uses the preset pause and exports a placement and a complete capture. Play the capture file on its own.

## Build from a fresh checkout

The audio scripts need Python 3 with NumPy and SciPy, plus FFmpeg with libmp3lame. The interactive pages also use Node 24, the client's dependencies and its Rust rules build. From the repository root, run the following commands.

```sh
npm ci --prefix client
rules/wasm/build.sh
cd experiments/sound-lab
python stamp.py
python palettes.py
node build.mjs
```

The Python scripts render the previews and write WAVs to `out/`. The stamp masters in `out/masters/` are 48 kHz. Both pages use the 24 kHz PCM16 layers in `out/stamp/` and `out/palettes/`. Open `out/Stamp.html` or `out/Palettes.html` in a browser. The pages embed the sounds, fonts, board rules and self-play positions.

Run `python test.py` with Python Playwright and Chromium to check the mixes, WAV exports, board replay and touch controls. [Fold](../fold/README.md) provides the board examples, WAV and ZIP helpers, plus the original Honed and Shell landings.

## Audio sources

The stamp study uses the following [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) recordings. The files in `inputs/stamps/` are Freesound's high-quality MP3 previews. Edit times refer to those files decoded to 48 kHz mono.

| File | Recording | Reference excerpt |
| --- | --- | --- |
| 448474.mp3 | [es-stamp.wav by eddies2000](https://freesound.org/people/eddies2000/sounds/448474/) | 0.047–0.612 s |
| 470710.mp3 | [traditional stamp.wav by I.fekry](https://freesound.org/people/I.fekry/sounds/470710/) | 0.476–1.096 s |
| 784653.mp3 | [stamp, stamping, document, office by treesound1951](https://freesound.org/people/treesound1951/sounds/784653/) | 10.270–10.657 s |

The earlier palette study uses separate generated Foley excerpts for the stamp, brush, wooden board and water in `inputs/palettes/`. The clear, settle and tuck layers come from the [Fold hybrid experiment](https://github.com/tommyyliu/vo/tree/342dea3/experiments/fold-hybrid/split).
