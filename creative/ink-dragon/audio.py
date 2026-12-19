"""Original score + sound design for 《墨龙》 (pure Python synthesis, no AI audio)."""
import os, math
import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 48000
DUR = 20.0
N = int(SR * DUR)
ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "out")
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(20261214)
PI = math.pi
TAU = 2 * PI

# Note frequencies
A4 = 440.0
def nf(name):
    names = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}
    n = name[:-1]; o = int(name[-1])
    return A4 * 2 ** ((names[n] + (o - 4) * 12 - 9) / 12.0)


def zeros():
    return np.zeros((N, 2), dtype=np.float64)


def add(buf, start, sig, gain=1.0, pan=0.0):
    """Add mono signal to stereo buffer at time start (seconds)."""
    i = int(round(start * SR))
    if i >= N:
        return
    if i < 0:
        sig = sig[-i:]; i = 0
    L = min(len(sig), N - i)
    if L <= 0:
        return
    if sig.ndim == 2:
        buf[i:i + L] += sig[:L] * gain
        return
    pan = max(-1.0, min(1.0, pan))
    gl = math.cos((pan + 1) * PI / 4)
    gr = math.sin((pan + 1) * PI / 4)
    buf[i:i + L, 0] += sig[:L] * gain * gl * 1.4142
    buf[i:i + L, 1] += sig[:L] * gain * gr * 1.4142


def add_stereo(buf, start, st, gain=1.0):
    i = int(round(start * SR))
    if i >= N:
        return
    L = min(len(st), N - i)
    if L <= 0:
        return
    buf[i:i + L] += st[:L] * gain


def env_asr(n, a, r, curve=1.0, hold=0.0):
    t = np.arange(n) / SR
    dur = n / SR
    env = np.ones(n)
    if a > 0:
        env *= np.clip(t / a, 0, 1) ** curve
    if r > 0:
        rel = np.clip((dur - t) / r, 0, 1) ** curve
        env *= rel
    return env


def fade(sig, a=0.005, r=0.005):
    n = len(sig)
    e = 1.0
    if n < 2:
        return sig
    w = int(a * SR); w2 = int(r * SR)
    if w > 1:
        ramp = np.linspace(0, 1, w) ** 1.5
        sig[:w] *= ramp[:, None] if sig.ndim == 2 else ramp
    if w2 > 1:
        ramp = np.linspace(1, 0, w2) ** 1.5
        sig[-w2:] *= ramp[:, None] if sig.ndim == 2 else ramp
    return sig


def butter_filt(sig, lo=None, hi=None, order=2, btype=None):
    nyq = SR / 2
    if btype is None:
        btype = "bandpass" if (lo and hi) else ("lowpass" if hi else "highpass")
    if btype == "bandpass":
        sos = signal.butter(order, [lo / nyq, hi / nyq], btype="bandpass", output="sos")
    elif btype == "lowpass":
        sos = signal.butter(order, hi / nyq, btype="lowpass", output="sos")
    else:
        sos = signal.butter(order, lo / nyq, btype="highpass", output="sos")
    return signal.sosfilt(sos, sig)


def noise(n, lo=None, hi=None, order=2):
    x = rng.standard_normal(n)
    if lo or hi:
        x = butter_filt(x, lo, hi, order)
    return x


# ------------------------------------------------------------------ reverb
def make_ir(seed, dur=3.0, decay=2.6, lp=5200, bright=0.0):
    r = np.random.default_rng(seed)
    n = int(dur * SR)
    t = np.arange(n) / SR
    ir = r.standard_normal(n) * np.exp(-t * decay)
    ir = butter_filt(ir, hi=lp, order=2)
    # early reflections
    for tap, amp in ((0.017, 0.45), (0.029, 0.32), (0.047, 0.26), (0.071, 0.20), (0.103, 0.14), (0.149, 0.10)):
        j = int(tap * SR * (0.85 + 0.3 * r.random()))
        if j < n:
            ir[j] += amp * (1 if r.random() > 0.5 else -1)
    ir /= np.sqrt(np.sum(ir ** 2)) + 1e-9
    return ir


IR_L = make_ir(101, 3.2, 2.2, 5600)
IR_R = make_ir(202, 3.2, 2.2, 5600)


def reverb(st, wet=0.30, pre=0.02):
    """st: (N,2) dry stereo. Returns wet-only stereo convolved with RIR."""
    # convolve per channel with the other side's IR for width
    l = signal.fftconvolve(st[:, 0], IR_L)[:N]
    r = signal.fftconvolve(st[:, 1], IR_R)[:N]
    out = np.stack([l, r], axis=1) * wet
    if pre > 0:
        p = int(pre * SR)
        if p > 0:
            out = np.concatenate([np.zeros((p, 2)), out[:-p]], axis=0)
    return out


# ------------------------------------------------------------------ guqin
def pluck(freq, dur=3.5, amp=1.0, bright=0.45, decay=2.8, slide_from=None, slide_time=0.10, vib=0.004, pan=0.0, click=0.35, harmonic=False):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = np.ones(n) * freq
    if slide_from is not None:
        f = freq + (slide_from - freq) * np.exp(-t / max(slide_time, 1e-3)) * (t < slide_time * 6)
    # delayed gentle vibrato
    f *= 1.0 + vib * np.sin(TAU * 4.6 * t + 0.4) * np.clip((t - 0.15) / 0.6, 0, 1)
    ph = TAU * np.cumsum(f) / SR
    y = np.zeros(n)
    if harmonic:
        # bell-like overtone: mostly fundamental + soft upper partials
        for k, a in ((1, 1.0), (2, 0.16), (3, 0.07), (4, 0.025)):
            if k * freq > SR * 0.45:
                break
            y += a * np.sin(k * ph + 0.1 * k) * np.exp(-t * (0.55 + 0.30 * k) / max(decay, 0.5))
            y += 0.3 * a * np.sin(k * ph * 1.002 + 1.1) * np.exp(-t * (0.65 + 0.35 * k) / max(decay, 0.5))
        # subtle air noise at attack
        y += noise(n, 1800, 5200) * np.exp(-t * 90) * 0.03
        y[:, ] = y  # no-op
        y = y * 0.75
    else:
        K = 14
        for k in range(1, K + 1):
            if k * freq > SR * 0.42:
                break
            ak = (1.0 / k ** 1.15) * (bright ** (np.log2(k + 1) * 0.5))
            # inharmonicity and two slightly detuned strings
            fk = k * (1.0 + 0.00018 * k * k)
            dec = (0.9 + 0.42 * k) / max(decay, 0.5)
            envk = np.exp(-t * dec) * (1.0 + 0.15 * np.exp(-t * 22.0) * (-1) ** k)
            y += ak * envk * (np.sin(fk * ph + 0.2 * k) + 0.35 * np.sin(fk * ph * 1.0009 + 0.7 * k))
        # low body thump and pluck click
        y += 0.28 * np.sin(ph * 0.5) * np.exp(-t * 4.2) * np.clip(t / 0.01, 0, 1)
        y += click * noise(n, 900, 3800) * np.exp(-t * 135) * 0.35
    env = env_asr(n, 0.003, min(0.6, dur * 0.25), curve=1.4)
    y *= env
    y = fade(y, 0.004, 0.02)
    # gentle lowpass for warmth
    y = butter_filt(y, hi=5400 if not harmonic else 6500, order=1)
    return y * amp


def guqin_gliss(f0, f1, dur, amp=0.4, pan=0.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = f0 * (f1 / f0) ** (t / dur)
    ph = TAU * np.cumsum(f) / SR
    y = np.zeros(n)
    for k in range(1, 10):
        y += (1.0 / k ** 1.25) * np.sin(k * ph + 0.2 * k) * np.exp(-t * (1.4 + 0.4 * k) / max(dur, 0.4))
    y += 0.25 * noise(n, 1200, 4200) * np.exp(-t * 30)
    y *= env_asr(n, 0.01, dur * 0.5, 1.2)
    return fade(y, 0.005, 0.03) * amp


# ------------------------------------------------------------------ xiao / dizi
def xiao_note(freq, dur, amp=1.0, vib=0.006, breath=0.35, attack=0.16, release=0.30, swell=0.15, pan=0.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    vdel = np.clip(t / (dur * 0.5), 0, 1)
    f = freq * (1.0 + vib * np.sin(TAU * 4.9 * t + 0.3) * vdel + 0.002 * np.sin(TAU * 0.7 * t))
    ph = TAU * np.cumsum(f) / SR
    tone = np.sin(ph) + 0.22 * np.sin(2 * ph + 0.2) + 0.08 * np.sin(3 * ph + 0.6) + 0.035 * np.sin(4 * ph)
    # breath noise shaped around the upper partials
    br = noise(n, 900, 4200, 2) * (0.65 + 0.35 * np.sin(ph * 1.0 + 0.5) ** 2)
    br += noise(n, 300, 1100, 1) * 0.35
    env = env_asr(n, attack, release, curve=1.15)
    env *= 1.0 + swell * np.sin(PI * np.clip(t / dur, 0, 1)) - 0.04 * np.cos(TAU * 5.2 * t)
    y = (tone + br * breath) * env
    y = butter_filt(y, hi=4200, order=1)
    return fade(y, 0.01, 0.02) * amp


def xiao_phrase(events, buf, gain=1.0, pan=-0.1):
    for (t0, dur, freq, amp) in events:
        y = xiao_note(freq, dur, amp, pan=pan)
        add(buf, t0, y, gain, pan)


# ------------------------------------------------------------------ erhu
def erhu_note(freq, dur, amp=1.0, slide_from=None, slide_time=0.12, vib=0.011, attack=0.09, release=0.16, bright=1.0, pan=0.15):
    n = int(dur * SR)
    t = np.arange(n) / SR
    if slide_from is not None:
        f = freq + (slide_from - freq) * np.exp(-t / max(slide_time, 0.01))
    else:
        f = np.ones(n) * freq
    f *= 1.0 + vib * np.sin(TAU * 5.6 * t + 0.2) * np.clip(t / 0.3, 0, 1)
    ph = TAU * np.cumsum(f) / SR
    y = np.zeros(n)
    for k in range(1, 24):
        fk = k * freq
        if fk > SR * 0.42:
            break
        # nasal formants around 1.2k and 2.8k, plus body
        form = 0.55 + 0.9 * np.exp(-((fk - 1250.0) / 700.0) ** 2) + 0.55 * np.exp(-((fk - 2850.0) / 650.0) ** 2) + 0.45 * np.exp(-((fk - 480.0) / 260.0) ** 2)
        ak = (1.0 / k) * form * (bright ** (k / 12.0))
        y += ak * np.sin(k * ph + 0.11 * k * k)
        y += 0.22 * ak * np.sin((k + 0.013) * ph + 0.07 * k)
    # bow noise
    y += 0.10 * noise(n, 1800, 5200) * (0.4 + 0.6 * np.abs(np.sin(ph * 0.5 + 0.3)))
    env = env_asr(n, attack, release, 1.0)
    env *= 0.88 + 0.12 * np.sin(PI * np.clip(t / dur, 0, 1))
    y *= env
    y = butter_filt(y, hi=5200, order=1)
    return fade(y, 0.008, 0.02) * amp * 0.55


def erhu_line(events, buf, gain=1.0, pan=0.12):
    for ev in events:
        t0, dur, freq, amp = ev[:4]
        sl = ev[4] if len(ev) > 4 else None
        y = erhu_note(freq, dur, amp, slide_from=sl, pan=pan)
        add(buf, t0, y, gain, pan)


# ------------------------------------------------------------------ strings / pads / horns
def ensemble_note(freq, dur, amp=1.0, attack=0.6, release=0.8, cutoff=1800.0, detune=0.004, vib=0.0035, voices=3, pan=0.0, swell=0.2):
    n = int(dur * SR)
    t = np.arange(n) / SR
    env = env_asr(n, attack, release, curve=1.2)
    env *= 1.0 + swell * np.sin(PI * np.clip(t / dur, 0, 1)) - swell * 0.5
    out = np.zeros((n, 2))
    for v in range(voices):
        det = 1.0 + detune * (v - (voices - 1) / 2.0)
        f = freq * det * (1.0 + vib * np.sin(TAU * (4.4 + 0.3 * v) * t + v * 1.7))
        ph = TAU * np.cumsum(f) / SR + 0.3 * v
        y = np.zeros(n)
        # band-limited saw with lowpass-like harmonic rolloff
        kmax = int(min(28, (SR * 0.40) // freq))
        for k in range(1, kmax + 1):
            roll = 1.0 / (1.0 + (k * freq / cutoff) ** 2.0)
            if roll < 0.004:
                break
            y += (roll / k) * np.sin(k * ph + 0.13 * k)
        p = pan + (v - (voices - 1) / 2.0) * 0.22
        gl = math.cos((max(-1, min(1, p)) + 1) * PI / 4)
        gr = math.sin((max(-1, min(1, p)) + 1) * PI / 4)
        out[:, 0] += y * gl
        out[:, 1] += y * gr
    out *= env[:, None] * 0.5
    out = np.stack([butter_filt(out[:, 0], hi=min(cutoff * 1.8, 7000), order=1),
                    butter_filt(out[:, 1], hi=min(cutoff * 1.8, 7000), order=1)], axis=1)
    return fade(out, 0.01, 0.02) * amp / math.sqrt(voices)


def pad_chord(notes, t0, dur, amp=0.22, attack=0.7, release=1.0, cutoff=1600.0, pan=0.0, swell=0.15, bright_env=None):
    n = int(dur * SR)
    out = np.zeros((n, 2))
    for i, f in enumerate(notes):
        y = ensemble_note(f, dur, 1.0, attack=attack, release=release, cutoff=cutoff, pan=pan, swell=swell, voices=3)
        out += y
    return out * amp / max(1.0, math.sqrt(len(notes)))


def horn_note(freq, dur, amp=1.0, attack=0.25, release=0.5, pan=0.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    env = env_asr(n, attack, release, 1.0)
    env *= 0.85 + 0.15 * np.sin(PI * np.clip(t / dur, 0, 1))
    f = freq * (1.0 + 0.002 * np.sin(TAU * 4.0 * t))
    ph = TAU * np.cumsum(f) / SR
    y = np.zeros(n)
    for k in range(1, 16):
        roll = 1.0 / (1.0 + (k * freq / 620.0) ** 2.2)
        if roll < 0.003:
            break
        y += roll * np.sin(k * ph + 0.05 * k * k) / k ** 0.7
    y += 0.05 * noise(n, 150, 900)
    y *= env
    y = butter_filt(y, hi=1100, order=1)
    return fade(y, 0.02, 0.03) * amp * 0.6


# ------------------------------------------------------------------ percussion
def drum_big(amp=1.0, decay=4.0, pitch=56.0, punch=1.0, dur=1.8, seed=None):
    n = int(dur * SR)
    t = np.arange(n) / SR
    r = np.random.default_rng(seed if seed is not None else rng.integers(1, 1 << 30))
    f = pitch * (1.0 + 0.95 * np.exp(-t * 42.0) + 0.06 * np.exp(-t * 7.0))
    ph = TAU * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t * decay)
    body += 0.45 * np.sin(1.58 * ph + 0.3) * np.exp(-t * decay * 1.55)
    body += 0.28 * np.sin(2.32 * ph + 0.8) * np.exp(-t * decay * 2.2)
    body += 0.18 * np.sin(3.15 * ph + 1.2) * np.exp(-t * decay * 3.0)
    thw = butter_filt(r.standard_normal(n), 70, 900, 2) * np.exp(-t * 38.0) * 0.55
    skin = butter_filt(r.standard_normal(n), 800, 3600, 2) * np.exp(-t * 95.0) * 0.35 * punch
    low_noise = butter_filt(r.standard_normal(n), hi=160, order=2) * np.exp(-t * 6.0) * 0.5
    y = body + thw + skin + low_noise
    y = np.tanh(y * 1.35) / 1.35
    y *= np.clip(t / 0.002, 0, 1)
    return fade(y, 0.002, 0.03) * amp


def drum_tanggu(amp=1.0, pitch=132.0, dur=0.55, seed=None, bright=1.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    r = np.random.default_rng(seed if seed is not None else rng.integers(1, 1 << 30))
    f = pitch * (1.0 + 0.5 * np.exp(-t * 60.0) + 0.10 * np.exp(-t * 12.0))
    ph = TAU * np.cumsum(f) / SR
    y = np.sin(ph) * np.exp(-t * 10.0)
    y += 0.5 * np.sin(1.6 * ph + 0.2) * np.exp(-t * 16.0)
    y += 0.3 * np.sin(2.4 * ph + 0.5) * np.exp(-t * 24.0)
    y += butter_filt(r.standard_normal(n), 500, 3200, 2) * np.exp(-t * 80.0) * 0.55 * bright
    y += butter_filt(r.standard_normal(n), hi=240, order=2) * np.exp(-t * 14.0) * 0.28
    y = np.tanh(y * 1.2) / 1.2
    y *= np.clip(t / 0.0015, 0, 1)
    return fade(y, 0.001, 0.02) * amp


def gong(amp=1.0, dur=4.0, base=110.0, bright=1.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    r = np.random.default_rng(77)
    y = np.zeros(n)
    partials = [(1.0, 0.9), (1.48, 0.55), (2.05, 0.45), (2.74, 0.35), (3.56, 0.25), (4.7, 0.18), (6.2, 0.12), (8.1, 0.08)]
    for k, (ratio, a) in enumerate(partials):
        f = base * ratio
        y += a * np.sin(TAU * f * t + 0.3 * k + 0.5 * np.sin(TAU * 0.7 * t + k)) * np.exp(-t * (0.28 + 0.14 * k))
    y += butter_filt(r.standard_normal(n), 1200, 6000, 2) * np.exp(-t * 8.0) * 0.20 * bright
    y += butter_filt(r.standard_normal(n), 200, 900, 2) * np.exp(-t * 2.2) * 0.12
    y *= np.clip(t / 0.008, 0, 1) * (1.0 + 0.15 * np.sin(TAU * 3.0 * t))
    y = np.tanh(y * 1.1) / 1.1
    return fade(y, 0.005, 0.1) * amp


def cymbal(amp=0.5, dur=2.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = rng.standard_normal(n)
    x = butter_filt(x, 2600, 12000, 2)
    env = np.exp(-t * 3.2) * (0.7 + 0.3 * np.abs(np.sin(TAU * 13.0 * t)))
    y = x * env
    return fade(y, 0.002, 0.05) * amp


# ------------------------------------------------------------------ SFX
def drop_sound(amp=1.0):
    # plink + low thump + small splash
    n = int(0.9 * SR)
    t = np.arange(n) / SR
    f = 1180.0 * np.exp(-t * 9.0) + 420.0
    ph = TAU * np.cumsum(f) / SR
    plink = np.sin(ph) * np.exp(-t * 18.0) * 0.7
    plink += 0.3 * np.sin(2.05 * ph) * np.exp(-t * 30.0)
    thump = np.sin(TAU * 68.0 * t) * np.exp(-t * 9.0) * 0.9
    splash = butter_filt(rng.standard_normal(n), 900, 7000, 2) * np.exp(-t * 24.0) * 0.35
    y = plink + thump + splash
    y *= np.clip(t / 0.002, 0, 1)
    return fade(y, 0.002, 0.05) * amp


def water_bed(t_start, dur, amp=0.4):
    """soft water/ink flow ambience as stereo buffer"""
    n = int(dur * SR)
    t = np.arange(n) / SR
    L = zeros()
    xl = butter_filt(rng.standard_normal(n), 250, 2600, 2)
    xr = butter_filt(rng.standard_normal(n), 250, 2600, 2)
    mod = 0.55 + 0.25 * np.sin(TAU * 0.35 * t) + 0.15 * np.sin(TAU * 0.9 * t + 1.0)
    env = env_asr(n, 0.4, 0.8, 1.0)
    y = np.stack([xl, xr], axis=1) * (mod * env)[:, None] * amp
    add_stereo(L, t_start, y)
    return L


def wind_bed(t_start, dur, amp=0.5, pre=0.3, release=0.6, low=250, high=2400, whistle=0.2, pan_wobble=0.3):
    n = int(dur * SR)
    t = np.arange(n) / SR
    L = zeros()
    a = butter_filt(rng.standard_normal(n), low, high, 2)
    b = butter_filt(rng.standard_normal(n), low * 1.6, high * 1.5, 2)
    w = butter_filt(rng.standard_normal(n), 1400, 3300, 2)
    env = env_asr(n, pre, release, 1.0)
    lfo = 0.55 + 0.25 * np.sin(TAU * 0.31 * t + 0.5) + 0.20 * np.sin(TAU * 0.83 * t + 1.6)
    lfo2 = 0.5 + 0.5 * np.sin(TAU * 0.45 * t + 2.0)
    mono = (a * lfo + b * (1 - lfo) * 0.55 + w * lfo2 * whistle) * env
    left = mono * (0.8 + pan_wobble * 0.5 * np.sin(TAU * 0.27 * t))
    right = mono * (0.8 - pan_wobble * 0.5 * np.sin(TAU * 0.27 * t))
    y = np.stack([left, right], axis=1) * amp
    add_stereo(L, t_start, y)
    return L


def whoosh(dur, amp=1.0, f_hi=5000, f_lo=260, rise=0.25, fall=0.35, q=0.8):
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = rng.standard_normal(n)
    # crossfade three bands with moving envelopes to suggest a sweep
    b1 = butter_filt(x, f_lo, (f_lo * f_hi) ** 0.5, 2)
    b2 = butter_filt(rng.standard_normal(n), (f_lo * f_hi) ** 0.5, f_hi, 2)
    b3 = butter_filt(rng.standard_normal(n), 2500, min(9000, f_hi * 1.8), 2)
    env = np.ones(n)
    env *= np.clip(t / (dur * rise), 0, 1) ** 1.4
    env *= np.clip((dur - t) / (dur * fall), 0, 1) ** 1.5
    sweep = t / dur
    y = b1 * (1 - sweep) + b2 * (0.5 + 0.5 * np.sin(PI * sweep)) + b3 * sweep
    y *= env
    return fade(y, 0.01, 0.03) * amp * 0.55


def brush_stroke(dur, amp=0.4, pan=0.0, bright=1.0, seed=None):
    n = int(dur * SR)
    t = np.arange(n) / SR
    r = np.random.default_rng(seed if seed is not None else rng.integers(1, 1 << 30))
    x = butter_filt(r.standard_normal(n), 650, 4200 * bright, 2)
    grain = 1.0 + 0.35 * np.sin(TAU * 28.0 * t + 0.7) + 0.20 * np.sin(TAU * 53.0 * t)
    env = np.clip(t / (dur * 0.35), 0, 1) ** 1.2 * np.clip((dur - t) / (dur * 0.45), 0, 1) ** 1.6
    env *= 0.75 + 0.25 * np.sin(PI * t / dur)
    y = x * env * grain
    y += butter_filt(r.standard_normal(n), 180, 600, 1) * env * 0.3
    y = butter_filt(y, hi=5500, order=1)
    return fade(y, 0.01, 0.02) * amp


def metal_grains(t0, t1, count=80, amp=0.3, seed=5):
    buf = zeros()
    r = np.random.default_rng(seed)
    for i in range(count):
        st = r.uniform(t0, t1)
        dur = r.uniform(0.02, 0.11)
        n = int(dur * SR)
        t = np.arange(n) / SR
        f = r.uniform(2300, 8200)
        f2 = f * r.uniform(1.35, 2.2)
        y = np.sin(TAU * f * t + r.uniform(0, 6)) * np.exp(-t * r.uniform(35, 95))
        y += 0.6 * np.sin(TAU * f2 * t) * np.exp(-t * r.uniform(50, 140))
        y += butter_filt(r.standard_normal(n), 1800, 9000, 2) * np.exp(-t * 160) * 0.10
        y *= np.clip(t / 0.006, 0, 1) ** 2
        add(buf, st, y * r.uniform(0.4, 1.0), amp, pan=r.uniform(-0.85, 0.85))
    return buf


def chirp_call(dur=0.35, f0=1800, f1=2500, amp=0.4, repeats=2, pan=-0.3, seed=3):
    buf = zeros()
    r = np.random.default_rng(seed)
    for k in range(repeats):
        n = int(dur * SR)
        t = np.arange(n) / SR
        # rapid trill with formant sweep
        base = np.linspace(f0, f1, n) * (1 + 0.08 * np.exp(-t * 12))
        fm = base + 110 * np.sin(TAU * 34.0 * t + k)
        ph = TAU * np.cumsum(fm) / SR
        y = np.sin(ph) + 0.4 * np.sin(2 * ph + 0.3) + 0.15 * np.sin(3 * ph)
        env = np.clip(t / 0.015, 0, 1) * np.clip((dur - t) / 0.10, 0, 1) ** 1.2
        env *= 0.7 + 0.3 * np.sin(TAU * 34.0 * t) ** 2
        y = y * env + r.standard_normal(n) * env * 0.10
        add(buf, k * (dur * 0.95 + 0.07), y, amp, pan=pan)
    return buf


def roar(dur=2.0, amp=1.0, f0=62.0, rise=0.28, roughness=27.0, bright=1.0, seed=9, shriek=0.5):
    n = int(dur * SR)
    t = np.arange(n) / SR
    r = np.random.default_rng(seed)
    # pitch contour: rise quickly then sag, with a rough subharmonic wobble
    u = t / dur
    contour = 0.82 + 0.42 * np.exp(-((u - 0.25) / 0.28) ** 2) + 0.10 * np.sin(PI * u * 2.0)
    f = f0 * contour
    f *= 1.0 + 0.018 * np.sin(TAU * roughness * t + 0.4 * np.sin(TAU * 8.0 * t))
    ph = TAU * np.cumsum(f) / SR
    src = np.zeros(n)
    for k in range(1, 34):
        if k * f0 * 1.4 > SR * 0.4:
            break
        src += np.sin(k * ph + 0.07 * k * k) / (k ** 0.82)
    src += 0.55 * butter_filt(r.standard_normal(n), 180, 2600, 2) * (0.7 + 0.3 * np.sin(TAU * 6.0 * t))
    # parallel growl resonances
    y = 0.45 * butter_filt(src, hi=650, order=2)
    y += 0.85 * butter_filt(src, 170, 420, 2)
    y += 0.60 * butter_filt(src, 430, 860, 2)
    y += 0.40 * butter_filt(src, 900, 1650, 2) * bright
    y += 0.20 * butter_filt(src, 1800, 3200, 2) * bright
    # rough amplitude modulation (two-rate growl)
    am = 0.62 + 0.30 * np.sin(TAU * roughness * 0.5 * t) + 0.15 * np.sin(TAU * roughness * t + 0.8)
    am = np.clip(am, 0.1, 1.2)
    y *= am
    # deep chest sub
    sub = np.sin(ph * 0.5) * 0.55 + np.sin(TAU * 41.0 * t) * 0.25
    y += sub * (0.6 + 0.3 * np.sin(TAU * roughness * 0.5 * t))
    # throaty high shriek layer at the beginning / peak
    if shriek > 0:
        sf = 620.0 * (1.0 + 0.35 * np.exp(-((u - 0.22) / 0.16) ** 2))
        sph = TAU * np.cumsum(sf * (1.0 + 0.03 * np.sin(TAU * 6.3 * t))) / SR
        sh = (np.sin(sph) + 0.4 * np.sin(2 * sph) + 0.2 * np.sin(3 * sph)) * np.exp(-((u - 0.20) / 0.20) ** 2)
        sh += r.standard_normal(n) * 0.3 * np.exp(-((u - 0.20) / 0.18) ** 2)
        sh = butter_filt(sh, 500, 3200, 2)
        y += sh * 0.35 * shriek
    y = np.tanh(y * 0.8) / 0.8
    # envelope: fast onset, long sustain, release
    env = np.clip(t / 0.10, 0, 1) ** 1.2 * np.clip((dur - t) / (dur * 0.38), 0, 1) ** 1.2
    env *= 0.82 + 0.18 * np.sin(TAU * 3.6 * t + 0.3)
    y *= env
    y = butter_filt(y, hi=4200, order=1)
    return fade(y, 0.015, 0.05) * amp


def seal_thud(amp=1.0):
    n = int(0.6 * SR)
    t = np.arange(n) / SR
    y = np.sin(TAU * 64.0 * t * (1 + 0.3 * np.exp(-t * 50))) * np.exp(-t * 16.0)
    y += 0.4 * butter_filt(rng.standard_normal(n), 180, 700, 2) * np.exp(-t * 55.0)
    y += 0.30 * butter_filt(rng.standard_normal(n), 1200, 4500, 2) * np.exp(-t * 120.0)
    y += 0.2 * np.sin(TAU * 310.0 * t) * np.exp(-t * 40.0)
    y = np.tanh(y * 1.2) / 1.2
    y *= np.clip(t / 0.001, 0, 1)
    return fade(y, 0.001, 0.04) * amp


def build_audio():
    print("synthesizing...", flush=True)
    B = {k: zeros() for k in ["guqin", "xiao", "erhu", "strings", "horn", "drum", "sfx", "roar", "lead"]}
    # ------------------------------------------------------------------ Act 1 & 2: guqin, water, ink
    g = B["guqin"]
    add(g, 0.10, pluck(nf("A5"), 4.0, 0.30, decay=3.2, harmonic=True), pan=-0.15)
    add(g, 0.55, pluck(nf("D5"), 4.0, 0.26, decay=3.0, harmonic=True), pan=0.18)
    add(g, 0.86, pluck(nf("F5"), 3.0, 0.16, decay=2.8, harmonic=True), pan=-0.05)
    # impact pluck
    add(g, 1.04, pluck(nf("D2"), 5.0, 0.95, bright=0.45, decay=4.0, slide_from=92.0, slide_time=0.06, pan=0.0), pan=0.0)
    add(g, 1.22, pluck(nf("A2"), 4.0, 0.50, bright=0.5, decay=3.6, pan=-0.2), pan=-0.2)
    add(g, 1.55, pluck(nf("A4"), 3.6, 0.20, decay=3.0, harmonic=True), pan=0.25)
    add(g, 1.92, pluck(nf("F4"), 3.4, 0.19, decay=3.0, harmonic=True), pan=-0.25)
    add(g, 2.30, pluck(nf("C5"), 3.2, 0.21, decay=3.0, harmonic=True), pan=0.1)
    add(g, 2.62, pluck(nf("D3"), 4.0, 0.55, bright=0.5, decay=3.8, slide_from=196.0, slide_time=0.18, pan=0.0), pan=0.05)
    add(g, 2.95, guqin_gliss(nf("A2"), nf("D3"), 0.45, 0.25), pan=-0.1)

    # water bed / ink flow
    add_stereo(B["sfx"], 0.0, water_bed(0.0, 3.0, 0.11))
    add(B["sfx"], 1.02, drop_sound(0.95), pan=0.0)
    add_stereo(B["sfx"], 0.0, reverb(water_bed(1.05, 1.75, 0.05), 0.4) * 0.5)
    add(B["sfx"], 1.25, whoosh(0.9, 0.16, 3000, 180, 0.45, 0.35, 0.6), pan=0.1)
    add(B["sfx"], 2.05, whoosh(1.1, 0.20, 5200, 240, 0.5, 0.3, 0.6), pan=-0.1)

    # ------------------------------------------------------------------ Act 3: xiao, cranes, zither
    xe = [
        (3.02, 0.95, nf("A4"), 0.32),
        (3.72, 0.62, nf("G4"), 0.30),
        (4.16, 0.80, nf("F4"), 0.30),
        (4.86, 1.05, nf("D4"), 0.25),
    ]
    xiao_phrase(xe, B["xiao"], gain=0.85, pan=-0.15)
    add(g, 3.20, pluck(nf("D3"), 4.0, 0.46, bright=0.42, decay=3.8), pan=0.1)
    add(g, 4.05, pluck(nf("A2"), 4.0, 0.40, bright=0.42, decay=3.8), pan=-0.1)
    # crane calls
    add_stereo(B["sfx"], 3.88, chirp_call(0.34, 1850, 2450, 0.20, 2, -0.25, 31) + reverb(chirp_call(0.34, 1850, 2450, 0.20, 2, -0.25, 31), 0.25) * 0.8)
    add_stereo(B["sfx"], 4.28, chirp_call(0.30, 2100, 1650, 0.16, 2, 0.20, 37) + reverb(chirp_call(0.30, 2100, 1650, 0.16, 2, 0.20, 37), 0.25) * 0.8)
    add_stereo(B["sfx"], 4.62, chirp_call(0.28, 2350, 2750, 0.12, 1, -0.45, 43) + reverb(chirp_call(0.28, 2350, 2750, 0.12, 1, -0.45, 43), 0.25) * 0.8)

    # ------------------------------------------------------------------ Act 4: drums + strings emerge
    dr = B["drum"]
    # low drum pulses, increasing
    for st, a in [(4.86, 0.60), (5.28, 0.66), (5.72, 0.74), (6.12, 0.82), (6.48, 0.88), (6.80, 0.94),
                  (7.06, 0.98), (7.26, 1.0), (7.42, 1.0), (7.54, 1.0), (7.62, 0.9)]:
        add(dr, st, drum_big(1.0, 4.2, 55.0, 1.0, seed=int(st * 100)), gain=a * 0.60, pan=0.0)
    # a few smaller tanggu pickups
    for st, a in [(5.95, 0.35), (6.65, 0.45), (7.16, 0.5), (7.34, 0.55), (7.50, 0.6), (7.66, 0.7)]:
        add(dr, st, drum_tanggu(1.0, 138.0, seed=int(st * 100)), gain=a * 0.32, pan=-0.2 if int(st * 10) % 2 else 0.2)
    # string pad Dm swelling underneath
    ch = [nf("D2"), nf("A2"), nf("D3"), nf("F3"), nf("A3")]
    add(B["strings"], 5.0, pad_chord(ch, 5.0, 2.72, amp=0.36, attack=1.1, release=0.45, cutoff=1250.0, swell=0.25), gain=0.80)
    add(B["strings"], 5.6, pad_chord([nf("D3"), nf("A3"), nf("D4"), nf("F4")], 5.6, 2.1, amp=0.22, attack=0.9, release=0.4, cutoff=1900.0, swell=0.3), gain=0.75)
    # low horn
    for st, f, d, a in [(5.5, nf("D2"), 1.9, 0.55), (6.55, nf("A2"), 1.15, 0.45)]:
        add(B["horn"], st, horn_note(f, d, a, attack=0.35, release=0.3), gain=0.75)
    # guqin tremolo-like pulse
    for i, st in enumerate(np.arange(5.4, 7.65, 0.17)):
        a = 0.24 * (0.4 + 0.6 * (st - 5.4) / 2.2)
        add(g, st, pluck(nf("D3") if i % 2 == 0 else nf("A3"), 0.5, a, bright=0.5, decay=1.2, click=0.15), pan=-0.25 if i % 2 else 0.25)
    # short emergence growl
    add_stereo(B["roar"], 5.30, np.stack([roar(0.85, 0.32, 72.0, shriek=0.25, seed=14)] * 2, axis=1), gain=0.55)

    # ------------------------------------------------------------------ Act 5: cloud whoosh, cut
    add_stereo(B["sfx"], 0.0, wind_bed(7.68, 1.62, amp=0.52, pre=0.12, release=0.55, low=180, high=2800, whistle=0.35))
    add(B["sfx"], 7.74, whoosh(1.0, 0.55, 5200, 160, 0.3, 0.45, 0.5), pan=0.0, gain=1.0)
    add(B["sfx"], 8.36, whoosh(0.95, 0.30, 3800, 300, 0.45, 0.35, 0.6), pan=-0.1)
    # soft low string drone entering near the end of act five
    add(B["strings"], 8.25, pad_chord([nf("D2"), nf("A2")], 8.25, 1.1, amp=0.20, attack=0.45, release=0.25, cutoff=700.0, swell=0.3), gain=0.8)
    # distant presence / glimmer as eyes appear
    add(B["xiao"], 8.62, xiao_note(nf("A5"), 0.55, 0.10, breath=0.2, attack=0.25, release=0.3), pan=0.15)
    add(B["xiao"], 8.86, xiao_note(nf("C6"), 0.50, 0.085, breath=0.2, attack=0.22, release=0.3), pan=-0.15)

    # ------------------------------------------------------------------ Act 6: build to 11.5 climax
    # string harmony: Dm -> C -> Dm/A riser
    add(B["strings"], 9.15, pad_chord([nf("D2"), nf("A2"), nf("D3"), nf("F3")], 9.15, 0.85, amp=0.34, attack=0.35, release=0.25, cutoff=950.0), gain=0.8)
    add(B["strings"], 9.95, pad_chord([nf("C2"), nf("G2"), nf("C3"), nf("E3"), nf("G3")], 9.95, 0.80, amp=0.40, attack=0.30, release=0.25, cutoff=1250.0), gain=0.8)
    add(B["strings"], 10.70, pad_chord([nf("D2"), nf("A2"), nf("D3"), nf("F3"), nf("A3")], 10.70, 0.76, amp=0.50, attack=0.25, release=0.12, cutoff=1650.0, swell=0.35), gain=0.9)
    add(B["strings"], 10.70, pad_chord([nf("D4"), nf("F4"), nf("A4"), nf("D5")], 10.70, 0.76, amp=0.34, attack=0.30, release=0.12, cutoff=2600.0, swell=0.45), gain=0.9)
    # rising horn
    add(B["horn"], 10.15, horn_note(nf("D2"), 0.7, 0.55, attack=0.15, release=0.1), gain=0.8)
    add(B["horn"], 10.80, horn_note(nf("A2"), 0.68, 0.62, attack=0.12, release=0.1), gain=0.85)
    # erhu melody climbing
    ev = [
        (9.45, 0.75, nf("A4"), 0.50, nf("D4")),
        (10.12, 0.55, nf("C5"), 0.52, None),
        (10.62, 0.40, nf("D5"), 0.58, None),
        (10.98, 0.42, nf("E5"), 0.62, None),
        (11.34, 0.52, nf("F5"), 0.68, None),
    ]
    erhu_line(ev, B["erhu"], gain=0.80, pan=0.15)
    # war drums accelerating
    roll = [(9.20, 0.46, 0.48), (9.95, 0.50, 0.50), (10.32, 0.52, 0.52), (10.56, 0.55, 0.55),
            (10.76, 0.58, 0.58), (10.92, 0.60, 0.60), (11.04, 0.62, 0.64), (11.14, 0.65, 0.68),
            (11.22, 0.68, 0.72), (11.30, 0.72, 0.76), (11.36, 0.75, 0.80), (11.42, 0.80, 0.84),
            (11.47, 0.84, 0.88)]
    for st, a, _ in roll:
        add(dr, st, drum_tanggu(1.0, 135.0 + 6 * ((st * 10) % 3), 0.58, seed=int(st * 1000)), gain=a * 0.42, pan=0.15 if int(st * 100) % 2 else -0.15)
    for st, a in [(10.00, 0.68), (10.58, 0.76), (10.95, 0.84), (11.22, 0.90), (11.40, 0.95)]:
        add(dr, st, drum_big(1.0, 4.0, 58.0, 1.0, 1.5, seed=int(st * 91)), gain=a * 0.62)
    # low riser and reverse-ish air
    add(B["sfx"], 10.45, whoosh(0.72, 0.28, 6500, 300, 0.65, 0.12, 0.5), pan=0.0)

    # ------------------------------------------------------------------ 11.50 CLIMAX
    T0 = 11.50
    add(dr, T0, drum_big(1.0, 3.2, 50.0, 1.2, 2.2, seed=1150), gain=1.15)
    add(dr, T0 + 0.015, gong(1.0, 4.2, 92.0, 1.0), gain=0.55)
    add(dr, T0 + 0.02, cymbal(1.0, 2.4), gain=0.35, pan=0.1)
    ch = [nf("D2"), nf("A2"), nf("D3"), nf("F3"), nf("A3"), nf("D4")]
    add(B["strings"], T0 - 0.06, pad_chord(ch, T0 - 0.06, 0.90, amp=0.62, attack=0.06, release=0.35, cutoff=2200.0, swell=0.25), gain=1.0)
    add(B["strings"], T0 - 0.04, pad_chord([nf("F4"), nf("A4"), nf("D5"), nf("F5")], T0 - 0.04, 0.86, amp=0.42, attack=0.06, release=0.35, cutoff=3400.0), gain=1.0)
    add(B["horn"], T0 - 0.04, horn_note(nf("D2"), 0.95, 0.85, attack=0.08, release=0.3), gain=0.9)
    add(B["horn"], T0 - 0.02, horn_note(nf("A2"), 0.9, 0.75, attack=0.08, release=0.3), gain=0.9)
    # roar starts just before the beat, peaks on it
    rl = roar(2.05, 0.95, 60.0, shriek=0.85, seed=21, bright=1.1)
    add(B["roar"], 11.44, rl, gain=1.05, pan=0.0)
    add(B["roar"], 11.46, roar(1.85, 0.55, 44.0, shriek=0.15, roughness=23.0, seed=22), gain=0.9, pan=0.0)
    # erhu + strings line after the hit
    erhu_line([(11.62, 0.55, nf("D5"), 0.62, None), (12.02, 0.30, nf("F5"), 0.58, None)], B["erhu"], gain=0.8)
    add(dr, 11.86, drum_big(1.0, 4.5, 56.0, 1.0, 1.15, seed=1186), gain=0.85)
    add(dr, 12.05, drum_big(1.0, 4.5, 56.0, 1.0, 1.15, seed=1205), gain=0.78)
    add(dr, 12.20, drum_tanggu(1.0, 140.0, 0.5, seed=1220), gain=0.35, pan=0.2)

    # ------------------------------------------------------------------ Act 7: dodge, air, scales, impacts
    # dodge whoosh
    add(B["sfx"], 12.29, whoosh(0.55, 0.75, 6200, 260, 0.20, 0.55, 0.5), pan=0.15)
    add(dr, 12.33, drum_big(1.0, 5.5, 48.0, 1.2, 1.2, seed=1233), gain=0.90)
    add(B["sfx"], 12.42, whoosh(0.32, 0.45, 4200, 500, 0.3, 0.4, 0.7), pan=-0.25)
    # continuous high-speed air rush
    add_stereo(B["sfx"], 0.0, wind_bed(12.48, 1.48, amp=0.38, pre=0.10, release=0.35, low=380, high=3800, whistle=0.5, pan_wobble=0.6))
    add(B["sfx"], 12.55, whoosh(1.15, 0.40, 7500, 400, 0.20, 0.35, 0.5), pan=-0.05)
    add_stereo(B["sfx"], 0.0, metal_grains(12.52, 13.62, 95, 0.20, seed=51))
    add_stereo(B["sfx"], 0.0, reverb(metal_grains(12.55, 13.55, 35, 0.10, seed=52), 0.25))
    # brush-wipe transition into act eight
    add(B["sfx"], 13.55, whoosh(0.62, 0.42, 5200, 150, 0.45, 0.35, 0.55), pan=0.0)
    # low impacts along the body
    add(dr, 12.62, drum_big(1.0, 6.0, 44.0, 0.9, 0.8, seed=1262), gain=0.5)
    add(dr, 13.05, drum_big(1.0, 6.0, 46.0, 0.9, 0.7, seed=1305), gain=0.45)

    # ------------------------------------------------------------------ Act 8: grand theme
    # chord progression: Dm (13.8-14.7), Bb (14.7-15.4), F (15.4-16.05), C (16.05-16.55), Dm (16.55-17.15)
    add(B["strings"], 13.76, pad_chord([nf("D2"), nf("A2"), nf("D3"), nf("F3"), nf("A3")], 13.76, 1.08, amp=0.52, attack=0.12, release=0.35, cutoff=2100.0, swell=0.3), gain=1.0)
    add(B["strings"], 13.80, pad_chord([nf("D4"), nf("F4"), nf("A4"), nf("D5")], 13.80, 1.0, amp=0.36, attack=0.15, release=0.35, cutoff=3200.0, swell=0.35), gain=1.0)
    add(B["strings"], 14.62, pad_chord([nf("A#1"), nf("F2"), nf("A#2"), nf("D3"), nf("F3"), nf("D4")], 14.62, 0.95, amp=0.45, attack=0.2, release=0.35, cutoff=2000.0, swell=0.3), gain=0.95)
    add(B["strings"], 15.38, pad_chord([nf("F2"), nf("C3"), nf("F3"), nf("A3"), nf("C4"), nf("F4")], 15.38, 0.88, amp=0.46, attack=0.2, release=0.3, cutoff=2200.0, swell=0.3), gain=0.95)
    add(B["strings"], 16.02, pad_chord([nf("C2"), nf("G2"), nf("C3"), nf("E3"), nf("G3"), nf("C4")], 16.02, 0.72, amp=0.42, attack=0.18, release=0.3, cutoff=2000.0), gain=0.95)
    add(B["strings"], 16.58, pad_chord([nf("D2"), nf("A2"), nf("D3"), nf("F3"), nf("A3"), nf("D4")], 16.58, 0.92, amp=0.40, attack=0.25, release=0.75, cutoff=1600.0, swell=0.15), gain=0.95)
    # horns
    add(B["horn"], 13.80, horn_note(nf("D2"), 1.0, 0.72, attack=0.12, release=0.25), gain=0.9)
    add(B["horn"], 14.65, horn_note(nf("A#1"), 0.95, 0.65, attack=0.15, release=0.25), gain=0.9)
    add(B["horn"], 15.42, horn_note(nf("F2"), 0.85, 0.70, attack=0.15, release=0.25), gain=0.9)
    add(B["horn"], 16.05, horn_note(nf("C2"), 0.62, 0.62, attack=0.12, release=0.25), gain=0.85)
    add(B["horn"], 16.60, horn_note(nf("D2"), 0.95, 0.55, attack=0.20, release=0.6), gain=0.85)
    # soaring erhu melody
    ev8 = [
        (13.86, 0.55, nf("D5"), 0.60, None),
        (14.28, 0.42, nf("F5"), 0.62, None),
        (14.68, 0.48, nf("G5"), 0.64, nf("F5")),
        (15.12, 0.34, nf("F5"), 0.60, None),
        (15.46, 0.52, nf("A5"), 0.68, nf("G5")),
        (15.96, 0.42, nf("G5"), 0.62, None),
        (16.36, 0.38, nf("F5"), 0.58, None),
        (16.72, 1.05, nf("D5"), 0.52, nf("F5")),
    ]
    erhu_line(ev8, B["erhu"], gain=0.85, pan=0.10)
    # big rhythmic drums
    for st, a in [(13.82, 0.95), (14.22, 0.72), (14.62, 0.82), (15.02, 0.72), (15.42, 0.84), (15.82, 0.76), (16.14, 0.80), (16.44, 0.60)]:
        add(dr, st, drum_big(1.0, 4.0, 55.0, 1.0, 1.5, seed=int(st * 100)), gain=a * 0.62)
    for st, a in [(14.42, 0.36), (14.82, 0.38), (15.22, 0.40), (15.62, 0.40), (15.98, 0.42), (16.28, 0.38)]:
        add(dr, st, drum_tanggu(1.0, 146.0, 0.45, seed=int(st * 93)), gain=a * 0.38, pan=-0.15 if int(st * 100) % 2 else 0.15)
    add(dr, 16.80, drum_big(1.0, 4.6, 52.0, 0.9, 1.4, seed=1680), gain=0.62)

    # ------------------------------------------------------------------ Act 9: brush, seal, guqin tail
    # brush strokes aligned with the calligraphy reveal (17.05 - 18.28)
    strokes = [
        (17.05, 0.34, 0.40, -0.10, 1.0, 501),
        (17.40, 0.24, 0.34, 0.15, 1.1, 502),
        (17.58, 0.20, 0.28, -0.15, 1.1, 503),
        (17.80, 0.32, 0.36, 0.05, 1.0, 504),
        (18.04, 0.14, 0.26, 0.20, 1.2, 505),
        (18.14, 0.18, 0.30, -0.05, 1.15, 506),
    ]
    for st, dur, a, pan, br, sd in strokes:
        y = brush_stroke(dur, a, pan=pan, bright=br, seed=sd)
        add(B["sfx"], st, y, pan=pan)
    bs_amb = brush_stroke(1.2, 0.12, seed=510)
    add_stereo(B["sfx"], 17.10, reverb(np.stack([bs_amb * 0.8, bs_amb], axis=1), 0.25))
    # soft swelling guqin drone under the writing
    add(g, 16.98, pluck(nf("D2"), 3.8, 0.30, bright=0.35, decay=4.2, click=0.1), pan=-0.05)
    add(B["strings"], 17.02, pad_chord([nf("D2"), nf("A2"), nf("D3")], 17.02, 1.8, amp=0.12, attack=0.5, release=0.9, cutoff=700.0), gain=0.9)
    # seal stamp
    add_stereo(B["sfx"], 18.40, np.stack([seal_thud(0.62)] * 2, axis=1), gain=1.0)
    add_stereo(B["sfx"], 18.42, reverb(np.stack([seal_thud(0.22)] * 2, axis=1), 0.3), gain=0.6)
    # closing guqin call
    add(g, 18.50, pluck(nf("D2"), 3.4, 0.62, bright=0.4, decay=4.5, click=0.15), pan=0.0)
    add(g, 18.56, pluck(nf("D4"), 3.0, 0.22, decay=3.4, harmonic=True), pan=0.2)
    add(g, 18.76, pluck(nf("A4"), 3.0, 0.20, decay=3.3, harmonic=True), pan=-0.2)
    add(g, 19.02, pluck(nf("D5"), 2.8, 0.18, decay=3.0, harmonic=True), pan=0.1)
    add(g, 19.24, pluck(nf("A5"), 2.6, 0.12, decay=2.8, harmonic=True), pan=-0.1)

    # ------------------------------------------------------------------ reverb sends / mix
    # guqin mostly wet-ish hall
    g_wet = reverb(B["guqin"], 0.20)
    x_wet = reverb(B["xiao"], 0.55)
    e_wet = reverb(B["erhu"], 0.42)
    s_wet = reverb(B["strings"], 0.50)
    h_wet = reverb(B["horn"], 0.45)
    d_wet = reverb(B["drum"], 0.20)
    r_wet = reverb(B["roar"], 0.38)
    sf_wet = reverb(B["sfx"], 0.20)
    mix = (B["guqin"] * 0.95 + g_wet * 0.50 +
           B["xiao"] * 0.95 + x_wet * 0.95 +
           B["erhu"] * 0.92 + e_wet * 0.80 +
           B["strings"] * 0.90 + s_wet * 0.65 +
           B["horn"] * 0.85 + h_wet * 0.55 +
           B["drum"] * 0.95 + d_wet * 0.32 +
           B["roar"] * 1.03 + r_wet * 0.55 +
           B["sfx"] * 1.0 + sf_wet * 0.35)

    # gentle master bus EQ: high-pass at 24 Hz, tame 300-600 mud slightly, air shelf
    for ch in range(2):
        x = mix[:, ch]
        x = signal.sosfilt(signal.butter(2, 24 / (SR / 2), btype="highpass", output="sos"), x)
        mix[:, ch] = x
    # glue: soft knee compression-ish + tanh limiter
    peak = np.max(np.abs(mix)) + 1e-9
    mix = mix / peak * 0.82
    # envelope follower style gentle compression
    mix = np.tanh(mix * 1.25) / 1.25
    # global fades: intro 0.15s fade-in, tail 0.35s fade-out at 20s
    n_in = int(0.15 * SR); n_out = int(0.30 * SR)
    mix[:n_in] *= np.linspace(0, 1, n_in)[:, None] ** 1.2
    mix[-n_out:] *= np.linspace(1, 0, n_out)[:, None] ** 1.4
    peak = np.max(np.abs(mix)) + 1e-9
    mix = mix / peak * 0.92
    rms = np.sqrt(np.mean(mix ** 2))
    print(f"peak {20 * np.log10(np.max(np.abs(mix))):.2f} dBFS, rms {20 * np.log10(rms):.2f} dBFS, samples {mix.shape}")
    out = os.path.join(OUT, "molong_audio.wav")
    wavfile.write(out, SR, (np.clip(mix, -1, 1) * 32767).astype(np.int16))
    print("wrote", out)
    return mix


if __name__ == "__main__":
    build_audio()
