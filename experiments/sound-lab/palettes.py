"""Render the six board colours and Beach, the other take on Slate and sand."""

import numpy as np
from scipy import signal
from scipy.io import wavfile

from audio import LIFT_MS, OUT, RATE as SR, ROOT, TAKES, energy, preview, write

INPUTS = ROOT / "inputs" / "palettes"
CUES = OUT / "palettes"
DESIGNS = ["slate", "sumi", "riso", "phosphor", "wood", "night"]


def read(p):
    s, x = wavfile.read(p)
    if x.ndim == 2:
        x = x.mean(1)
    return signal.resample_poly(x.astype(float) / 32768, SR, s)


def time(ms):
    return np.arange(24 * ms) / 24


def attack(t, a):
    return np.sin(np.clip(t / a, 0, 1) * np.pi * 0.5) ** 2


def env(t, a, d):
    return attack(t, a) * np.exp(-t / d)


def sine(t, f, b=0, k=7, phase=0):
    return np.sin(0.002 * np.pi * (t * f + b * k * (1 - np.exp(-t / k))) + phase)


def bp(x, lo, hi):
    return signal.sosfiltfilt(signal.butter(2, (lo, hi), "bandpass", fs=SR, output="sos"), x)


def norm(x, e=1):
    return x * np.sqrt(e / energy(x, SR))


def pad(x, t, ms=0):
    return np.pad(x, (int(ms * 24), len(t)))[: len(t)]


def fade(x, a=0.6, r=8):
    t = np.arange(len(x)) / 24
    return x * attack(t, a) * attack(t[::-1], r)


def take(name, i):
    if name in ("honed-place", "shell-place"):
        preset = name.split("-")[0].capitalize()
        return read(ROOT.parent / "fold" / preset / f"place-{i + 1}.wav")
    return read(INPUTS / f"{name}-{i + 1}.wav")


def mix(*layers):
    return sum(a * norm(x) for a, x in layers)


def soft(x):
    return np.tanh(x * 6.4)


def render(i, water, E):
    t = time(112)
    u = time(160)
    v = [1, 0.991, 1.01, 0.997][i]
    a = t * v
    b = u * v
    h = pad(take("honed-place", i), t)
    shell = pad(take("shell-place", i), t)
    stamp = read(INPUTS / f"stamp{i}.wav")
    brush = read(INPUTS / f"brush{i}.wav")
    stroke = signal.resample_poly(brush, 5, 3)[: len(u)]
    quiet = bp(stroke, 420, 3150)
    clear = take("clear-bend", i)
    settle = take("settle-bend", i)
    tuck = take("tuck-bend", i)

    def emit(name, dry, bend, ms, gain):
        p = norm(fade(dry[: ms * 24]), E)
        q = norm(fade(bend, 1.2, 12), E * 10 ** (gain / 10))
        write(CUES / f"{name}-place-{i + 1}.wav", p)
        write(CUES / f"{name}-bend-{i + 1}.wav", q)

    # Reference. Reassemble Honed from the split samples.
    write(CUES / f"slate-place-{i + 1}.wav", take("honed-place", i))
    write(CUES / f"slate-bend-{i + 1}.wav", tuck)
    # Sumi. A low seal stamp over a spread of ink. Most of the fibres live in the release.
    imprint = soft(bp(pad(stamp, t), 117, 1900) * env(t, 0.95, 14) * 15)
    wash = quiet[: len(t)] * env(t, 6, 17)
    padbody = env(t, 2, 15) * (sine(a, 355, 90, 4) + 0.4 * sine(a, 510, 70, 4, 0.4))
    p = mix((0.74, imprint), (0.19, wash), (0.68, padbody), (0.26, h))
    seep = quiet * attack(u, 33) * attack(143 - u, 69)
    blot = env(u, 26, 27) * (sine(b, 284, 237, 15, 0.2) + 0.28 * sine(b, 540, 164, 17))
    bend = mix((0.45, seep), (0.68, blot), (0.42, settle))
    emit("sumi", p, bend, 91, -4.3)
    # Riso. Two impressions offset by only 6 ms. A spring catches and shuts over a removal.
    reg = env(t, 1.35, 7) * (sine(a, 635, 147, 5) + 0.4 * sine(a, 1165, 162, 5))
    click = pad(bp(stamp, 650, 3900), t, 6) * env(t, 6.3, 9)
    roller = bp(pad(stamp, t), 209, 2300) * env(t, 1.4, 11)
    p = mix((0.55, reg), (0.49, shell), (0.58, roller), (0.57, click))
    latch = env(u, 15, 14) * (sine(b, 403, 296, 15) + 0.56 * sine(b, 704, 620, 9))
    rub = bp(stroke, 360, 2900) * env(u, 23, 28)
    bend = mix((0.66, latch), (0.35, rub), (0.6, clear * env(u, 6, 30)))
    emit("riso", p, bend, 65, -3.2)
    # Phosphor. Quick contact and inharmonic glass partials, a trace of light moving above them.
    glow = env(t, 1.4, 23) * (sine(a, 570, 76, 4) + 0.37 * sine(a, 946, 105, 4, 0.2))
    glint = env(t, 0.65, 5) * (sine(a, 1984, 89, 3) + 0.46 * sine(a, 3270, 43, 3))
    p = mix((0.78, glow), (0.25, glint), (0.50, shell))
    after = env(u, 27, 32) * (sine(b, 995, -170, 22) + 0.35 * sine(b, 1530, -239, 17))
    bend = mix((0.59, after), (0.42, clear), (0.65, env(u, 28, 43) * sine(b, 316, 103, 19)))
    emit("phosphor", p, bend, 110, -5.4)
    # Wood. A light click above the lower modes of a walnut board.
    knock = env(t, 1.55, 12.2) * (sine(a, 229, 48, 3) + 0.62 * sine(a, 382, 65, 5, 0.16))
    fibre = env(t, 0.55, 3.4) * (sine(a, 1335, 117, 5) + 0.62 * sine(a, 2320, 0, 7, 0.56))
    timber = read(INPUTS / f"board{i % 3}.wav")
    timber = pad(signal.resample_poly(timber, 100, [104, 110, 116, 111][i]), t)
    timber = bp(timber, 125, 2500) * np.exp(-t / 37)
    p = mix((0.82, timber), (0.21, knock), (0.19, fibre), (0.32, h), (0.19, imprint))
    bend = mix((0.75, settle), (0.50, env(u, 18, 22) * sine(b, 204, 163, 19)), (0.31, tuck))
    emit("wood", p, bend, 92, -3.45)
    # Night. The same hand as Slate, softened highs, longer muted contact.
    shadow = env(t, 3.7, 27) * (sine(a, 302, 77, 6) + 0.38 * sine(a, 453, 68, 10, 0.52))
    p = mix((0.68, bp(h, 115, 900) * attack(t, 2.5)), (0.75, shadow), (0.135, h))
    fall = env(u, 32, 38) * (sine(b, 221, 256, 29) + 0.47 * sine(b, 396, 374, 20))
    bend = mix((0.72, fall), (0.4, bp(tuck, 150, 990)), (0.31, settle))
    emit("night", p, bend, 112, -4.3)

    # Beach. Match the same board and gesture with a short retreat of water.
    def cut(at, ms):
        return water[at * 24 : (at + ms) * 24]

    t = time(82)
    u = time(160)
    h = pad(take("honed-place", i), t)
    wash = bp(cut([1230, 834, 1470, 1040][i], 82), 630, 3860) * env(t, 2.1, 16)
    shell = pad(take("shell-place", i), t)
    v = [0.993, 1.017, 1, 0.981][i]
    touch = env(t, 1.6, 12) * (sine(t * v, 361, 110, 4) + 0.29 * sine(t * v, 672, 120, 4))
    p = mix((0.68, h), (0.23, bp(shell, 880, 3450)), (0.52, touch), (0.135, wash))
    p = norm(fade(p), E)
    edge = (
        bp(cut([1752, 1815, 3300, 3322][i], 160), 410, 3200) * attack(u, 30) * attack(146 - u, 70)
    )
    foam = (
        bp(cut([1920, 2070, 3440, 3630][i], 160), 990, 4350) * attack(u, 52) * attack(160 - u, 75)
    )
    curl = env(u, 25, 34) * (sine(u * v, 511, -228, 28) + 0.43 * sine(u * v, 782, -268, 25))
    q = mix((0.32, edge), (0.255, foam), (0.56, curl), (0.59, take("settle-bend", i)))
    q = norm(fade(q, 1.5, 15), E * 0.43)
    write(CUES / f"beach-place-{i + 1}.wav", p)
    write(CUES / f"beach-bend-{i + 1}.wav", q)


def sequence(names):
    roll = np.zeros((len(names) * 4 * SR, 2))
    for j, name in enumerate(names):
        for at, i, capture, pan in [
            (180, 0, False, 0),
            (780, 0, True, 0),
            (1450, 1, False, -0.10),
            (1830, 2, False, 0.13),
            (2210, 3, True, -0.03),
            (2750, 0, False, 0.12),
            (3010, 2, False, -0.06),
            (3270, 1, True, 0.03),
        ]:
            x = pad(read(CUES / f"{name}-place-{i + 1}.wav"), time(165))
            if capture:
                x += pad(read(CUES / f"{name}-bend-{i + 1}.wav"), time(165), LIFT_MS)
            n = j * 4 * SR + at * 24
            roll[n : n + len(x), :] = x[:, None] * np.array(
                [np.cos((1 + pan) * np.pi / 4), np.sin((1 + pan) * np.pi / 4)]
            )
    return roll


if __name__ == "__main__":
    water = read(INPUTS / "wavelets.wav")
    level = energy(take("honed-place", 0), SR)
    for i in range(TAKES):
        render(i, water, level)
    preview("Palettes", sequence(DESIGNS))
    preview("Beach", sequence(["slate", "beach"]))
