#!/usr/bin/env python3
"""Offline modal-synthesis metric probe for the six v2 placement families (stdlib only)."""

import math

SR = 48000


def modal_render(dur, bodies, modes, click, sat=1.3, room_wet=0.18, lp_fc=5500):
    n = int(SR * dur)
    out = [0.0] * n
    seed = 0x12345678

    def rnd():
        nonlocal seed
        seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
        return seed / 2147483648.0 - 1.0

    b_phases = [0.0] * len(bodies)
    m_phases = [0.0] * len(modes)
    click_lp = 0.0
    out_lp = 0.0
    a_out = 1.0 - math.exp(-2.0 * math.pi * lp_fc / SR)

    for i in range(n):
        t = i / SR
        s = 0.0
        for bi, (f_inf, chirp, tau_p, amp, tau_d, atk) in enumerate(bodies):
            f = f_inf * (1.0 + chirp * math.exp(-t / tau_p))
            b_phases[bi] += 2.0 * math.pi * f / SR
            env = (1.0 - math.exp(-t / atk)) * math.exp(-t / tau_d)
            s += amp * env * math.sin(b_phases[bi])

        for mi, (f_inf, chirp, tau_p, amp, tau_d, atk) in enumerate(modes):
            f = f_inf * (1.0 + chirp * math.exp(-t / tau_p))
            m_phases[mi] += 2.0 * math.pi * f / SR
            env = (1.0 - math.exp(-t / atk)) * math.exp(-t / tau_d)
            s += amp * env * math.sin(m_phases[mi])

        if click:
            c_amp, c_dur, c_fc = click
            if t < c_dur:
                w = math.sin(math.pi * t / c_dur) ** 1.5
                a_c = 1.0 - math.exp(-2.0 * math.pi * c_fc / SR)
                click_lp += a_c * (rnd() - click_lp)
                s += c_amp * w * (0.45 + 0.9 * click_lp)

        if sat > 1.0:
            s = math.tanh(s * sat) / math.tanh(sat)

        out_lp += a_out * (s - out_lp)
        out[i] = out_lp

    if room_wet > 0:
        taps = [
            (0.0053, 0.24),
            (0.0091, 0.19),
            (0.0147, 0.13),
            (0.0223, 0.085),
            (0.0319, 0.055),
            (0.0443, 0.032),
        ]
        wet = [0.0] * n
        for d_s, g in taps:
            d = int(d_s * SR)
            for i in range(d, n):
                wet[i] += out[i - d] * g
        wlp = 0.0
        a_w = 1.0 - math.exp(-2.0 * math.pi * 2400 / SR)
        for i in range(n):
            wlp += a_w * (wet[i] - wlp)
            out[i] = out[i] * (1.0 - room_wet * 0.2) + wlp * room_wet

    peak = max(abs(x) for x in out)
    rms = math.sqrt(sum(x * x for x in out[: int(SR * 0.08)]) / int(SR * 0.08))
    peak_t = max(range(n), key=lambda i: abs(out[i])) / SR * 1000
    e_10 = sum(x * x for x in out[: int(SR * 0.01)])
    e_40 = sum(x * x for x in out[: int(SR * 0.04)])
    e_all = sum(x * x for x in out)
    diff_rms = math.sqrt(sum((out[i + 1] - out[i]) ** 2 for i in range(n - 1)) / (n - 1))
    full_rms = math.sqrt(e_all / n)
    f_eff = (diff_rms * SR) / (2 * math.pi * full_rms) if full_rms > 0 else 0.0
    return dict(
        dbfs=20 * math.log10(peak + 1e-9),
        rms80=rms,
        peak_ms=peak_t,
        f_eff=f_eff,
        e10=e_10 / (e_all + 1e-12),
        e40=e_40 / (e_all + 1e-12),
    )


if __name__ == "__main__":
    palettes = {
        "thock": modal_render(
            0.14,
            bodies=[(152, 0.45, 0.004, 0.65, 0.024, 0.0005), (295, 0.35, 0.003, 0.32, 0.016, 0.0004)],
            modes=[(740, 0.22, 0.0025, 0.26, 0.0095, 0.0003), (1380, 0.15, 0.002, 0.19, 0.0065, 0.00025), (2290, 0.1, 0.0015, 0.11, 0.0042, 0.0002)],
            click=(0.35, 0.0011, 3200),
            sat=1.6,
            room_wet=0.22,
            lp_fc=5200,
        ),
        "river": modal_render(
            0.14,
            bodies=[(196, 0.32, 0.0035, 0.58, 0.018, 0.0004), (410, 0.2, 0.0025, 0.22, 0.012, 0.0003)],
            modes=[(680, 0.18, 0.002, 0.24, 0.009, 0.00025), (1210, 0.12, 0.0018, 0.22, 0.007, 0.0002), (2040, 0.08, 0.0015, 0.15, 0.0048, 0.0002), (3180, 0.06, 0.001, 0.07, 0.003, 0.00015)],
            click=(0.28, 0.0009, 3600),
            sat=1.35,
            room_wet=0.24,
            lp_fc=5600,
        ),
        "ceramic": modal_render(
            0.14,
            bodies=[(268, 0.25, 0.003, 0.42, 0.015, 0.00035)],
            modes=[(945, 0.14, 0.002, 0.28, 0.014, 0.00025), (1790, 0.1, 0.0015, 0.2, 0.011, 0.0002), (2940, 0.06, 0.001, 0.1, 0.0065, 0.00018)],
            click=(0.22, 0.0008, 4000),
            sat=1.2,
            room_wet=0.25,
            lp_fc=6000,
        ),
        "felt": modal_render(
            0.14,
            bodies=[(128, 0.35, 0.005, 0.72, 0.028, 0.0012), (255, 0.22, 0.004, 0.26, 0.017, 0.001)],
            modes=[(590, 0.12, 0.003, 0.14, 0.008, 0.0008), (1080, 0.08, 0.002, 0.07, 0.005, 0.0006)],
            click=(0.14, 0.0016, 1700),
            sat=1.45,
            room_wet=0.2,
            lp_fc=2600,
        ),
        "chime": modal_render(
            0.16,
            bodies=[(293.66, 0.18, 0.003, 0.44, 0.022, 0.0006), (587.33, 0.05, 0.004, 0.14, 0.048, 0.001)],
            modes=[(880.0, 0.02, 0.003, 0.075, 0.052, 0.0012), (1479.98, 0.01, 0.002, 0.032, 0.034, 0.001)],
            click=(0.18, 0.0011, 2400),
            sat=1.15,
            room_wet=0.28,
            lp_fc=4400,
        ),
        "glass": modal_render(
            0.14,
            bodies=[(218, 0.25, 0.003, 0.46, 0.016, 0.0004)],
            modes=[(1490, 0.08, 0.0018, 0.22, 0.016, 0.0002), (2840, 0.05, 0.0012, 0.11, 0.011, 0.00018), (4120, 0.03, 0.001, 0.04, 0.006, 0.00015)],
            click=(0.18, 0.0007, 4500),
            sat=1.15,
            room_wet=0.24,
            lp_fc=6200,
        ),
    }
    for k, v in palettes.items():
        print(
            f"{k:8s} peak={v['dbfs']:5.1f}dB rms80={v['rms80']:.3f} "
            f"peak@{v['peak_ms']:4.2f}ms f_eff={v['f_eff']:5.0f}Hz "
            f"e10={v['e10'] * 100:4.1f}% e40={v['e40'] * 100:4.1f}%"
        )
