"""Build the Sumi stamp study from three CC0 recordings.

render() yields a name, a press, and a return for each design. All edit points
are milliseconds. They refer to the decoded Freesound previews in inputs/stamps.
"""

import subprocess
import numpy as np
from scipy import signal

from audio import LIFT_MS, OUT, RATE, ROOT, TAKES, energy, preview, write

SR = 48000
MS = SR // 1000
LEVEL = 26.6  # Placement energy at 48 kHz, matched to Honed at 24 kHz.
MASTERS = OUT / "masters"
CUES = OUT / "stamp"


def load(sound_id):
    path = ROOT / "inputs" / "stamps" / f"{sound_id}.mp3"
    data = subprocess.check_output(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-i",
            path,
            "-ac",
            "1",
            "-ar",
            str(SR),
            "-f",
            "f32le",
            "-",
        ]
    )
    return np.frombuffer(data, dtype="<f4").astype(float)


def fade(y, attack=0.5, release=8):
    def ramp(t, ms):
        return np.sin(np.clip(t / ms, 0, 1) * np.pi / 2) ** 2

    t = np.arange(len(y)) / MS
    return y * ramp(t, attack) * ramp(t[::-1], release)


def fit(y, duration, delay=0):
    n = round(duration * MS)
    return np.pad(y, (round(delay * MS), n))[:n]


def shift(y, speed):
    return signal.resample_poly(y, 1000, round(speed * 1000))


def crop(y, at, end, attack=0.5, release=10):
    return fade(y[round(MS * at) : round(MS * end)], attack, release)


def band(y, lo=50, hi=19000):
    return signal.sosfiltfilt(
        signal.butter(2, [lo, hi], btype="bandpass", fs=SR, output="sos"), y
    )


def norm(x, level=1):
    return x * np.sqrt(level / energy(x, SR))


def layer(*layers):
    return sum(g * norm(x) for g, x in layers)


def decay(y, tau, offset=0):
    return y * np.exp(-np.maximum(np.arange(len(y)) / MS - offset, 0) / tau)


def capture(press, lift):
    delay = MS * LIFT_MS
    mix = np.zeros(max(len(press), delay + len(lift)))
    mix[: len(press)] += press
    mix[delay : delay + len(lift)] += lift
    return mix


def render(i, rubber, office, document):
    # The hand stamp has one good contact. Vary its speed a little on each take.
    speed = [1, 0.987, 1.018, 0.968][i]
    thud = shift(crop(rubber, 496.5, 778, 1, 30), speed)

    # The office mechanism starts moving before it hits the paper.
    start = [64, 1106, 3804, 3120][i]
    impact = [123, 1142, 3869, 3164][i]
    release = [326, 1324, 4059, 3371][i]
    down = crop(office, start, impact + 138, 0.9, 36)
    up = crop(office, release, release + 137, 2, 32)
    yield (
        "office",
        norm(band(down), LEVEL),
        norm(fit(band(up), 402, release - start - LIFT_MS), LEVEL * 0.42),
    )

    # The shorter pause here comes from the recordist's hand.
    contact = [10288, 6731, 14916, 16744][i]
    lift = [10402, 6868, 15037, 16884][i]
    tap = crop(document, contact, lift, 1.5, 19)
    edge = crop(document, lift, lift + 139, 1.2, 27)
    yield (
        "document",
        norm(band(tap), LEVEL),
        norm(fit(band(edge), 280, lift - contact - LIFT_MS), LEVEL * 0.33),
    )

    # Stamp. Align the heavy thud with the bottom of the mechanism's stroke.
    rate = 0.925
    foot = fit(decay(band(thud, 52, 3280), 92, 22), 257, (impact - start) / rate - 11)
    arm = fit(shift(band(down, 130, 7600), rate), 257)
    lift_at = [234, 222, 239, 230][i] - LIFT_MS
    snap = fit(shift(band(up, 310, 7000), 0.90), 424, lift_at)
    felt = fit(shift(band(edge, 280, 4800), 0.855), 424, lift_at + 11)
    press = norm(fade(layer((1.10, foot), (0.83, arm)), 0.45, 21), LEVEL)
    rebound = norm(fade(layer((0.88, snap), (0.24, felt)), 0.45, 34), LEVEL * 0.65**2)
    yield "stamp", press, rebound

    # Seal. Keep the instant of contact and a shorter, quieter lift.
    body = fit(decay(band(thud, 90, 6000), 40, 5), 124)
    front = fit(decay(band(tap, 540, 7300), 16, 2), 124)
    impression = fit(
        decay(band(crop(office, impact - 17, impact + 65), 690, 5850), 32, 4), 124, 1.5
    )
    ink = layer((0.9, body), (0.325, front), (0.3, impression))
    spring = fit(shift(band(up, 350, 4800), 1.16), 192, 55)
    paper = fit(shift(band(edge, 470, 4400), 1.18), 192, 46)
    back = layer((0.58, spring), (0.56, paper))
    yield "seal", norm(fade(ink, 0.8, 20), LEVEL), norm(fade(back, 0.4, 23), LEVEL * 0.245)


def asset(name, y):
    write(MASTERS / f"{name}.wav", y, SR)
    write(CUES / f"{name}.wav", signal.resample_poly(y, RATE, SR))


def listening_mix(sources, takes):
    # The standalones have extra gain for listening away from the game.
    singles = {
        "Stamp": sources["office"],
        "Vo-Stamp": capture(*takes["stamp", 1]),
        "Vo-Seal": capture(*takes["seal", 1]),
    }
    for name, x in singles.items():
        gain = min(0.84 / np.max(abs(x)), np.sqrt(165 / energy(x, SR)))
        write(OUT / f"{name}.wav", gain * x, SR)

    reel = np.zeros(SR * 10)

    def add(ms, x, level=138):
        start = ms * MS
        reel[start : start + len(x)] += norm(x, level)

    for i, name in enumerate(["office", "rubber", "document"]):
        add(150 + 1250 * i, sources[name])
    for i, name in enumerate(["stamp", "seal"]):
        add(3900 + i * 1250, capture(*takes[name, 1]))
    for at, n, taken in [
        (6400, 1, False),
        (6850, 2, False),
        (7300, 3, True),
        (7940, 4, False),
        (8240, 3, False),
        (8540, 1, False),
        (8840, 2, True),
        (9350, 4, True),
    ]:
        press, lift = takes["seal", n]
        add(at, capture(press, lift) if taken else press, 109 * (1 + 0.245 * taken))
    reel *= 0.87 / abs(reel).max()
    preview("Stamp-study", reel, SR)


def main():
    rubber, office, document = map(load, [470710, 448474, 784653])
    sources = {
        "rubber": crop(rubber, 476, 1096, 8, 32),
        "office": crop(office, 47, 612, 6, 25),
        "document": crop(document, 10270, 10657, 5, 25),
    }
    for name, x in sources.items():
        asset("source-" + name, norm(x, 1.42 * LEVEL))
    takes = {}
    for n in range(1, TAKES + 1):
        for name, press, lift in render(n - 1, rubber, office, document):
            takes[name, n] = press, lift
            asset(f"{name}-place-{n}", press)
            asset(f"{name}-bend-{n}", lift)
            write(MASTERS / f"{name}-capture-{n}.wav", capture(press, lift), SR)
    listening_mix(sources, takes)


if __name__ == "__main__":
    main()
