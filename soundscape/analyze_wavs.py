#!/usr/bin/env python3
"""Acoustic profiler for client/src/lib/board/{placement,capture}.wav (stdlib only)."""

import math
import struct
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def analyze(path: Path) -> None:
    with wave.open(str(path), "rb") as w:
        nch, sw, sr, nf = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        raw = w.readframes(nf)
    if sw != 2:
        raise ValueError(f"Expected 16-bit PCM in {path}, got sample width {sw}")
    samples = struct.unpack(f"<{nf * nch}h", raw)
    ch0 = [samples[i * nch] / 32768.0 for i in range(nf)]
    ch1 = [samples[i * nch + (1 if nch > 1 else 0)] / 32768.0 for i in range(nf)]

    peak = max(max(abs(x) for x in ch0), max(abs(x) for x in ch1))
    rms = math.sqrt(sum((x * x + y * y) / 2 for x, y in zip(ch0, ch1)) / nf)
    peak_idx = max(range(nf), key=lambda i: abs(ch0[i]))

    win = sr // 100  # 10 ms
    env = [
        round(math.sqrt(sum(x * x for x in ch0[i : i + win]) / len(ch0[i : i + win])), 4)
        for i in range(0, nf, win)
    ]

    mid_e = sum(((a + b) * 0.5) ** 2 for a, b in zip(ch0, ch1))
    side_e = sum(((a - b) * 0.5) ** 2 for a, b in zip(ch0, ch1))
    side_ratio = math.sqrt(side_e / mid_e) if mid_e > 0 else 0.0

    cwin = sr // 50  # 20 ms
    zcr_freqs = []
    for i in range(0, min(nf, sr), cwin):
        seg = ch0[i : i + cwin]
        if max(abs(x) for x in seg) < 0.01:
            zcr_freqs.append(0)
            continue
        zc = sum(1 for a, b in zip(seg, seg[1:]) if (a <= 0 < b) or (a >= 0 > b))
        zcr_freqs.append(round(zc * sr / (2 * len(seg))))

    def top_peaks(start_ms: float, dur_ms: float) -> list[tuple[int, float]]:
        s = int(start_ms * sr / 1000)
        n = min(int(dur_ms * sr / 1000), nf - s)
        if n <= 0:
            return []
        seg = [
            ch0[s + i] * (0.5 - 0.5 * math.cos(2 * math.pi * i / n))
            for i in range(n)
        ]
        mags = []
        for f in range(40, 4000, 20):
            ang = -2 * math.pi * f / sr
            re = sum(x * math.cos(ang * i) for i, x in enumerate(seg))
            im = sum(x * math.sin(ang * i) for i, x in enumerate(seg))
            mags.append((math.hypot(re, im), f))
        mags.sort(reverse=True)
        chosen: list[tuple[int, float]] = []
        for m, f in mags:
            if all(abs(f - cf) >= 80 for cf, _ in chosen):
                chosen.append((f, round(m, 1)))
            if len(chosen) == 5:
                break
        return chosen

    rel = path.relative_to(ROOT)
    print(f"--- {rel} ---")
    print(
        f"sr={sr}, ch={nch}, dur={nf / sr * 1000:.1f}ms, "
        f"peak={peak:.3f} ({20 * math.log10(peak):.1f}dBFS), rms={rms:.3f}, "
        f"peak_at={peak_idx / sr * 1000:.2f}ms, side/mid={side_ratio:.3f}"
    )
    print(f"env(10ms rms): {env}")
    print(f"zcr freq(20ms): {zcr_freqs}")
    print(f"peaks 0-30ms:   {top_peaks(0, 30)}")
    print(f"peaks 20-80ms:  {top_peaks(20, 80)}")
    print(f"peaks 60-130ms: {top_peaks(60, 70)}")


if __name__ == "__main__":
    for rel in ["client/src/lib/board/placement.wav", "client/src/lib/board/capture.wav"]:
        analyze(ROOT / rel)
