"""Shared level matching and export helpers for the two listening studies."""

from pathlib import Path
import subprocess

import numpy as np
from scipy import signal
from scipy.io import wavfile

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "out"
RATE = 24000
LIFT_MS = 5
TAKES = 4


def energy(x, rate):
    """K-weighted energy of a short gesture, including its full decay."""
    for f, q in [(1681.97445, 0.70717524), (38.13547, 0.50032704)]:
        a = np.tan(np.pi * f / rate)
        d = 1 + a / q + a * a
        if f > 1000:
            h = 10 ** (3.99984385 / 20)
            b = h**0.49966677
            numerator = (
                np.array([h + b * a / q + a * a, 2 * (a * a - h), h - b * a / q + a * a]) / d
            )
        else:
            numerator = [1, -2, 1]
        x = signal.lfilter(numerator, [1, 2 * (a * a - 1) / d, (1 - a / q + a * a) / d], x)
    return np.sum(x**2)


def write(path, x, rate=RATE):
    peak = np.max(np.abs(x))
    if not peak < 0.995:
        raise ValueError(f"{path} peaks at {peak}")
    path.parent.mkdir(parents=True, exist_ok=True)
    wavfile.write(path, rate, np.rint(32768 * x).astype("<i2"))


def preview(name, x, rate=RATE):
    """Keep a small listening copy in Git and the PCM master under out/."""
    path = OUT / f"{name}.wav"
    write(path, x, rate)
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-i",
            path,
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "192k",
            ROOT / "previews" / f"{name}.mp3",
        ],
        check=True,
    )
