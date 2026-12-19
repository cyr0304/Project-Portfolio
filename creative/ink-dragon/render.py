"""Render 《墨龙》 to MP4 (procedural frames + synthesized audio)."""
import os, sys, time, argparse, subprocess, math
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from film import Film, ROOT, DUR, FPS, T_FREEZE

FFMPEG = r"tools/ffmpeg.exe" if os.path.exists(r"tools/ffmpeg.exe") else "ffmpeg"

SEGS = [(0.0, 3.0), (3.0, 4.8), (4.8, 7.7), (7.7, 9.2), (9.2, 12.3), (12.3, 13.8), (13.8, 16.9), (16.9, T_FREEZE)]


def seg_bounds(t):
    for lo, hi in SEGS:
        if lo <= t < hi:
            return lo, hi
    return 16.9, T_FREEZE


def subframe_count(t):
    if t >= T_FREEZE:
        return 1
    if 4.95 < t < 5.65:
        return 2
    if 11.20 <= t < 12.30:
        return 2
    if 13.50 <= t < 14.28:
        return 6
    if 12.50 <= t < 12.96:
        return 6
    if 12.30 <= t < 13.80:
        return 4
    if 13.80 <= t < 16.90:
        return 2
    return 1


def render_ldr_frame(film, i, shutter=0.55, verbose=False):
    t = i / FPS
    if t >= T_FREEZE:
        film.render_frame(T_FREEZE, i)
        return film.g.read(film.final, "f1", 3), 1
    n = subframe_count(t)
    if n <= 1:
        film.render_frame(t, i)
        return film.g.read(film.final, "f1", 3), 1
    lo, hi = seg_bounds(t)
    dt = (t - lo) / (hi - lo)  # 0..1 inside segment
    acc = np.zeros((film.H, film.W, 3), dtype=np.float32)
    for k in range(n):
        off = ((k + 0.5) / n - 0.5) * shutter / FPS
        ts = min(max(t + off, lo + 0.0005), hi - 0.0005)
        film.render_frame(ts, i, )
        acc += film.g.read(film.final, "f1", 3).astype(np.float32)
    acc /= n
    return np.clip(acc + 0.5, 0, 255).astype(np.uint8), n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--width", type=int, default=3840)
    ap.add_argument("--height", type=int, default=2160)
    ap.add_argument("--fps", type=int, default=60)
    ap.add_argument("--out", default=os.path.join(ROOT, "out", "molong_4k60.mp4"))
    ap.add_argument("--start", type=float, default=0.0)
    ap.add_argument("--end", type=float, default=DUR)
    ap.add_argument("--audio", default=os.path.join(ROOT, "out", "molong_audio.wav"))
    ap.add_argument("--log", default=os.path.join(ROOT, "out", "render.log"))
    ap.add_argument("--encoder", default="h264_nvenc")
    ap.add_argument("--bitrate", default="60M")
    ap.add_argument("--crf", default="15")
    ap.add_argument("--preset", default="p7")
    ap.add_argument("--no-mb", action="store_true")
    ap.add_argument("--frames-dir", default="")
    ap.add_argument("--max-frames", type=int, default=0)
    args = ap.parse_args()

    W, H, fps = args.width, args.height, args.fps
    film = Film(W, H)
    total_frames = int(round((args.end - args.start) * fps))
    if args.max_frames:
        total_frames = min(total_frames, args.max_frames)
    if not args.no_mb:
        global subframe_count
        _old = subframe_count
        subframe_count = (lambda t, _f=_old: _f(t))
    else:
        def _one(t):
            return 1
        global_ = globals()
        global_["subframe_count"] = _one

    encoder_args = ["-c:v", args.encoder]
    if "nvenc" in args.encoder:
        encoder_args += ["-preset", args.preset, "-tune", "hq", "-rc", "vbr", "-b:v", args.bitrate,
                         "-maxrate", "110M", "-bufsize", "220M", "-spatial-aq", "1", "-temporal-aq", "1",
                         "-aq-strength", "8", "-rc-lookahead", "32", "-multipass", "2", "-g", str(fps), "-bf", "2"]
        if "hevc" not in args.encoder:
            encoder_args += ["-profile:v", "high", "-level", "5.2"]
    else:
        encoder_args += ["-preset", "slow", "-crf", args.crf, "-g", str(fps)]
    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "warning",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(fps), "-i", "-"]
    if os.path.exists(args.audio) and os.path.getsize(args.audio) > 1000:
        cmd += ["-i", args.audio]
    cmd += ["-map", "0:v:0"]
    if os.path.exists(args.audio) and os.path.getsize(args.audio) > 1000:
        cmd += ["-map", "1:a:0", "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-ac", "2"]
    cmd += encoder_args + ["-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709",
                           "-colorspace", "bt709", "-movflags", "+faststart", "-t", f"{total_frames / fps:.6f}",
                           args.out]

    logf = open(args.log, "w", encoding="utf-8")
    def log(msg):
        print(msg, flush=True)
        logf.write(msg + "\n"); logf.flush()

    log("cmd: " + " ".join(cmd))
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    t0 = time.time()
    try:
        for j in range(total_frames):
            i = int(round(args.start * fps)) + j
            t = i / fps
            t1 = time.time()
            arr, n = render_ldr_frame(film, i, verbose=False)
            if args.frames_dir:
                os.makedirs(args.frames_dir, exist_ok=True)
                from PIL import Image
                Image.fromarray(arr).save(os.path.join(args.frames_dir, f"frame_{i:05d}.png"))
            proc.stdin.write(np.ascontiguousarray(arr).tobytes())
            el = time.time() - t0
            if j % 30 == 0 or j == total_frames - 1:
                eta = el / (j + 1) * (total_frames - j - 1)
                log(f"frame {j + 1}/{total_frames}  t={t:6.3f}s  sub={n}  frame_time={time.time() - t1:5.2f}s  elapsed={el:6.1f}s  eta={eta:6.1f}s")
        proc.stdin.close()
        err = proc.stderr.read().decode("utf-8", errors="replace")
        rc = proc.wait()
        if err.strip():
            log("ffmpeg stderr:\n" + err[-4000:])
        log(f"ffmpeg exit code {rc}; total {time.time() - t0:.1f}s -> {args.out}")
    finally:
        logf.close()


if __name__ == "__main__":
    main()
