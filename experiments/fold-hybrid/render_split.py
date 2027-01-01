#!/usr/bin/env python3
"""Render split-layer Fold hybrid WAVs using only Python stdlib + existing experiments/fold assets.

Extracts Astra's exact contact and bend layers from ../fold/{Honed,Shell}/ (zero loss since
capture-i.wav == pad(place-i.wav, 3960) + amount * bend-i.wav), then renders three alternative
bend layers (settle, clear, gather) plus a subtle self-capture/no-op cue, all BS.1770 K-weighted
loudness-matched to Honed's tuck bend at 24 kHz mono PCM16.
"""

import math
import random
import struct
import wave
from pathlib import Path

SR = 24000
HERE = Path(__file__).resolve().parent
FOLD = HERE.parent / "fold"
OUT = HERE / "split"
LEAD_SAMPLES = int(0.005 * SR)  # 5 ms exact lead-in before Honed/Shell bend starts
BEND_LEN = 3960 - LEAD_SAMPLES  # 160 ms


def read_wav_mono(path: Path) -> tuple[int, list[float]]:
    with wave.open(str(path), "rb") as w:
        nch, sw, sr, nf = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        raw = w.readframes(nf)
    if sw != 2:
        raise ValueError(f"Expected 16-bit PCM in {path}")
    ints = struct.unpack(f"<{nf * nch}h", raw)
    if nch == 1:
        return sr, [x / 32768.0 for x in ints]
    return sr, [sum(ints[i * nch + c] for c in range(nch)) / (nch * 32768.0) for i in range(nf)]


def resample_linear(xs: list[float], src_sr: int, dst_sr: int, rate: float = 1.0) -> list[float]:
    step = (src_sr / dst_sr) * rate
    n = int(len(xs) / step)
    out = []
    for i in range(n):
        pos = i * step
        j = int(pos)
        if j + 1 >= len(xs):
            break
        frac = pos - j
        out.append(xs[j] * (1.0 - frac) + xs[j + 1] * frac)
    return out


def write_wav_mono(path: Path, xs: list[float]) -> None:
    peak = max((abs(x) for x in xs), default=0.0)
    assert peak < 0.99, f"Clipping risk in {path}: peak={peak:.4f}"
    pcm = [max(-32767, min(32767, int(math.floor(x * 32768.0 + 0.5)))) for x in xs]
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(struct.pack(f"<{len(pcm)}h", *pcm))


def biquad_filter(xs: list[float], b: tuple[float, float, float], a: tuple[float, float, float]) -> list[float]:
    b0, b1, b2 = b
    a0, a1, a2 = a
    b0, b1, b2, a1, a2 = b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0
    x1 = x2 = y1 = y2 = 0.0
    out = [0.0] * len(xs)
    for i, x in enumerate(xs):
        y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1 = x1, x
        y2, y1 = y1, y
        out[i] = y
    return out


def butter_lp(xs: list[float], fc: float, q: float = 0.70710678) -> list[float]:
    w0 = 2.0 * math.pi * fc / SR
    alpha = math.sin(w0) / (2.0 * q)
    cw = math.cos(w0)
    b = ((1.0 - cw) / 2.0, 1.0 - cw, (1.0 - cw) / 2.0)
    a = (1.0 + alpha, -2.0 * cw, 1.0 - alpha)
    return biquad_filter(xs, b, a)


def butter_hp(xs: list[float], fc: float, q: float = 0.70710678) -> list[float]:
    w0 = 2.0 * math.pi * fc / SR
    alpha = math.sin(w0) / (2.0 * q)
    cw = math.cos(w0)
    b = ((1.0 + cw) / 2.0, -(1.0 + cw), (1.0 + cw) / 2.0)
    a = (1.0 + alpha, -2.0 * cw, 1.0 - alpha)
    return biquad_filter(xs, b, a)


def bandpass(xs: list[float], lo: float, hi: float) -> list[float]:
    return butter_lp(butter_hp(xs, lo), hi)


def kweight_energy(xs: list[float]) -> float:
    # BS.1770 K-weighting response at 24 kHz (matches experiments/fold/render.py)
    y = xs
    for freq, q in [(1681.97445, 0.70717524), (38.13547, 0.50032704)]:
        k = math.tan(math.pi * freq / SR)
        d = 1.0 + k / q + k * k
        if freq > 1000.0:
            v = 10.0 ** (3.99984385 / 20.0)
            b = v ** 0.49966677
            num = ((v + b * k / q + k * k) / d, 2.0 * (k * k - v) / d, (v - b * k / q + k * k) / d)
        else:
            num = (1.0 / d, -2.0 / d, 1.0 / d)
        den = (1.0, 2.0 * (k * k - 1.0) / d, (1.0 - k / q + k * k) / d)
        y = biquad_filter(y, num, den)
    return sum(v * v for v in y)


def norm_to(xs: list[float], target_energy: float) -> list[float]:
    e = kweight_energy(xs)
    assert e > 1e-12, "Silent buffer"
    g = math.sqrt(target_energy / e)
    out = [x * g for x in xs]
    peak = max(abs(x) for x in out)
    if peak > 0.90:
        s = 0.90 / peak
        out = [x * s for x in out]
    return out


def rise(t_ms: float, length_ms: float) -> float:
    u = max(0.0, min(1.0, t_ms / length_ms))
    s = math.sin(u * math.pi * 0.5)
    return s * s


def trim(xs: list[float], fade_in_ms: float = 0.8, fade_out_ms: float = 12.0) -> list[float]:
    n = len(xs)
    out = [0.0] * n
    for i, x in enumerate(xs):
        ti = i / 24.0
        to = (n - 1 - i) / 24.0
        out[i] = x * rise(ti, fade_in_ms) * rise(to, fade_out_ms)
    return out


def tone_sample(t_ms: float, f: float, delta: float, sweep_ms: float, phase: float = 0.0) -> float:
    return math.sin(0.002 * math.pi * (f * t_ms + delta * sweep_ms * (1.0 - math.exp(-t_ms / sweep_ms))) + phase)


def pad_or_cut(xs: list[float], n: int) -> list[float]:
    if len(xs) >= n:
        return xs[:n]
    return xs + [0.0] * (n - len(xs))


def make_settle(i: int, pebble_grain: list[float], ref_e: float) -> list[float]:
    # Grounded slab/stone settle: ~70% less downward chirp than tuck so it reads as weight giving
    # way rather than a rubbery water drop, with pebble grain lifted enough for phone speakers.
    vel = [0.992, 1.008, 1.0, 0.996][i]
    body = [0.0] * BEND_LEN
    for k in range(BEND_LEN):
        t = k / 24.0
        vt = vel * t
        env = rise(t, 24.0) * math.exp(-t / 29.0)
        sig = (
            0.78 * tone_sample(vt, 268.0, 88.0, 14.0)
            + 0.56 * tone_sample(vt, 492.0, 108.0, 12.0, 0.35)
            + 0.30 * math.exp(-t / 18.0) * tone_sample(vt, 860.0, 90.0, 10.0, 0.8)
        )
        body[k] = env * sig
    body_n = norm_to(trim(body, 1.0, 14.0), 1.0)
    grain_raw = bandpass(pad_or_cut(pebble_grain, BEND_LEN), 520.0, 2100.0)
    grain = [grain_raw[k] * rise(k / 24.0, 14.0) * math.exp(-(k / 24.0) / 34.0) for k in range(BEND_LEN)]
    grain_n = norm_to(trim(grain, 1.0, 14.0), 1.0)
    mix = [0.72 * body_n[k] + 0.62 * grain_n[k] for k in range(BEND_LEN)]
    return norm_to(trim(mix, 0.8, 14.0), ref_e)


def make_clear(i: int, china_raw: list[float], pebble_grain: list[float], ref_e: float) -> list[float]:
    # Phone-speaker legible release: lifts spectrally above Honed's 320-480 Hz contact using
    # a gentle upward ceramic/mineral contour + restrained china/pebble foley (650-3200 Hz).
    vel = [0.985, 1.015, 1.002, 0.992][i]
    ring = [0.0] * BEND_LEN
    for k in range(BEND_LEN):
        t = k / 24.0
        vt = vel * t
        env = rise(t, 16.0) * math.exp(-t / 28.0)
        # Subtle upward drift (-delta) = "lifting off / clearing space" instead of downward bloop
        sig = (
            tone_sample(vt, 760.0, -90.0, 26.0)
            + 0.45 * tone_sample(vt, 1140.0, -110.0, 22.0, 0.4)
            + 0.18 * math.exp(-t / 15.0) * tone_sample(vt, 1890.0, 40.0, 9.0, 0.9)
        )
        ring[k] = env * sig
    ring_n = norm_to(trim(ring, 1.2, 16.0), 1.0)
    china_bp = bandpass(pad_or_cut(china_raw, BEND_LEN), 780.0, 3100.0)
    peb_bp = bandpass(pad_or_cut(pebble_grain, BEND_LEN), 700.0, 2900.0)
    foley = [
        (0.55 * china_bp[k] + 0.45 * peb_bp[k]) * rise(k / 24.0, 10.0) * math.exp(-(k / 24.0) / 24.0)
        for k in range(BEND_LEN)
    ]
    foley_n = norm_to(trim(foley, 1.0, 14.0), 1.0)
    mix = [0.74 * ring_n[k] + 0.50 * foley_n[k] for k in range(BEND_LEN)]
    return norm_to(trim(mix, 1.0, 16.0), ref_e * 0.95)


def make_gather(i: int, pebble_grain: list[float], china_raw: list[float], ref_e: float) -> list[float]:
    # Single crisp muted stone-dish tick (scheduled 1-4x in JS scaled by removed.length).
    n = int(0.068 * SR)
    vel = [0.97, 1.03, 0.99, 1.015][i]
    tap = [0.0] * n
    for k in range(n):
        t = k / 24.0
        vt = vel * t
        env_b = (1.0 - math.exp(-t / 0.45)) * math.exp(-t / 7.5)
        env_m = (1.0 - math.exp(-t / 0.25)) * math.exp(-t / 5.2)
        tap[k] = (
            0.35 * env_b * tone_sample(vt, 370.0, 60.0, 4.0)
            + 0.42 * env_m * tone_sample(vt, 1340.0, 85.0, 2.5, 0.2)
            + 0.25 * env_m * tone_sample(vt, 2410.0, 60.0, 2.0, 0.7)
        )
    tap_n = norm_to(trim(tap, 0.3, 8.0), 1.0)
    g = bandpass(pad_or_cut(pebble_grain, n), 900.0, 3400.0)
    c = bandpass(pad_or_cut(china_raw, n), 1200.0, 3600.0)
    foley = [(0.65 * g[k] + 0.35 * c[k]) * math.exp(-(k / 24.0) / 8.0) for k in range(n)]
    foley_n = norm_to(trim(foley, 0.3, 8.0), 1.0)
    mix = [0.72 * tap_n[k] + 0.45 * foley_n[k] for k in range(n)]
    return norm_to(trim(mix, 0.3, 8.0), ref_e * 0.42)


def make_noop(i: int, ref_place_e: float) -> list[float]:
    # Soft damped low tuck so a self-capture no-op pass reads distinctly on phones and headphones.
    n = int(0.095 * SR)
    rng = random.Random(700 + i)
    out = [0.0] * n
    for k in range(n):
        t = k / 24.0
        env = rise(t, 3.0) * math.exp(-t / 19.0)
        sig = (
            0.75 * tone_sample(t, 240.0 + i * 8.0, 52.0, 9.0)
            + 0.55 * tone_sample(t, 520.0 + i * 10.0, 44.0, 7.0, 0.5)
            + 0.22 * math.exp(-t / 11.0) * tone_sample(t, 760.0, 28.0, 5.0, 0.9)
        )
        grain = (rng.random() * 2 - 1) * 0.08 * math.exp(-t / 3.0)
        out[k] = env * sig + grain
    out = butter_lp(out, 1900.0)
    return norm_to(trim(out, 1.5, 14.0), ref_place_e * 0.48)


def summarize(label: str, xs: list[float]) -> None:
    pk = max(abs(x) for x in xs)
    rms = math.sqrt(sum(x * x for x in xs) / len(xs))
    ke = kweight_energy(xs)
    # Phone-band energy ratio (450-4200 Hz) vs total
    ph = bandpass(xs, 450.0, 4200.0)
    ph_ratio = sum(x * x for x in ph) / (sum(x * x for x in xs) + 1e-12)
    print(
        f"{label:22s} dur={len(xs)/SR*1000:5.1f}ms pk={20*math.log10(pk+1e-9):5.1f}dB "
        f"rms={rms:.4f} K={10*math.log10(ke+1e-12):5.1f}dB phone_450_4k2={ph_ratio*100:4.1f}%"
    )


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    c_sr, china_raw_all = read_wav_mono(FOLD / "inputs" / "china0.wav")
    china_res = resample_linear(china_raw_all, c_sr, SR, rate=0.77)[24:]

    tuck_energies = []
    place_energies = []

    for i in range(4):
        idx = i + 1
        # Exact extraction of Honed & Shell contact + Honed's tuck bend
        _, h_pl = read_wav_mono(FOLD / "Honed" / f"place-{idx}.wav")
        _, h_cap = read_wav_mono(FOLD / "Honed" / f"capture-{idx}.wav")
        _, s_pl = read_wav_mono(FOLD / "Shell" / f"place-{idx}.wav")
        h_bend_full = [h_cap[k] - (h_pl[k] if k < len(h_pl) else 0.0) for k in range(len(h_cap))]
        h_bend = h_bend_full[LEAD_SAMPLES:]  # starts right at 5.0 ms

        write_wav_mono(OUT / f"honed-place-{idx}.wav", h_pl)
        write_wav_mono(OUT / f"shell-place-{idx}.wav", s_pl)
        write_wav_mono(OUT / f"tuck-bend-{idx}.wav", h_bend)

        tuck_e = kweight_energy(h_bend)
        place_e = kweight_energy(h_pl)
        tuck_energies.append(tuck_e)
        place_energies.append(place_e)

        p_sr, peb_all = read_wav_mono(FOLD / "inputs" / f"pebble{i}.wav")
        peb_res = resample_linear(peb_all[24:], p_sr, SR, rate=[1.1, 1.07, 1.08, 1.11][i])

        settle = make_settle(i, peb_res, tuck_e)
        clear = make_clear(i, china_res, peb_res, tuck_e)
        gather = make_gather(i, peb_res, china_res, tuck_e)

        write_wav_mono(OUT / f"settle-bend-{idx}.wav", settle)
        write_wav_mono(OUT / f"clear-bend-{idx}.wav", clear)
        write_wav_mono(OUT / f"gather-tap-{idx}.wav", gather)

        if i == 0:
            summarize("honed-place-1", h_pl)
            summarize("shell-place-1", s_pl)
            summarize("tuck-bend-1 (exact)", h_bend)
            summarize("settle-bend-1", settle)
            summarize("clear-bend-1", clear)
            summarize("gather-tap-1", gather)

    for i in range(2):
        noop = make_noop(i, sum(place_energies) / len(place_energies))
        write_wav_mono(OUT / f"noop-{i + 1}.wav", noop)
        if i == 0:
            summarize("noop-1", noop)

    total_bytes = sum(p.stat().st_size for p in OUT.glob("*.wav"))
    print(f"wrote {len(list(OUT.glob('*.wav')))} wavs, total={total_bytes} bytes")


if __name__ == "__main__":
    main()
