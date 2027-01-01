# Fold · Board sound experiments

The game still uses Ripple when board sounds are enabled. These experiments keep a placement and a removal in a single gesture. Start with **Honed** for a slightly grainy landing and a soft downward bend.

Each preset directory contains mono 24 kHz PCM16 WAVs. Play one file per accepted move. On a removal, use the capture file alone because it includes the contact. Rotate the takes independently of colour.

| Preset | Contact | Bend | Bend level |
| --- | --- | --- | --- |
| Fold | Original | Original | 100% |
| Velvet | Velvet | Seal | 94% |
| Shell | Shell | Pinch | 100% |
| Honed | Honed | Press | 92% |

## Iterate

Run these commands from the repository root with Node 24, Python 3, NumPy and SciPy. The board preview uses the same rules build as the client.

```sh
npm ci --prefix client
rules/wasm/build.sh
cd experiments/fold
python render.py
node build.mjs
```

Open the generated `Fold.html` locally. Keys 1–4 select a preset. Compare contacts with one bend, or change the bend while holding the contact fixed. Save WAV set exports matched placement and capture files. The generated `Fold-comparison.wav` gives each preset four seconds in table order.

Edit `render.py` to change the textures. It uses the earlier Fold and Slate samples and short excerpts of generated pebble and ceramic Foley in `inputs/`. It rebuilds the four preset directories and the individual layers used by the mixer. Honed uses the `fired` contact and `tuck` bend. Keep the preset values in the renderer and `workshop.js` in sync.

Run `python test.py` with Python Playwright and Chromium on PATH to compare the browser exports against the WAVs and check the board, touch controls and all 25 combinations.
