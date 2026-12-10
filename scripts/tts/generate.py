"""Tạo audio tiếng Việt cho hocde.vn bằng VieNeu-TTS v3 Turbo.

Đầu vào: texts.jsonl ({"id","text"} mỗi dòng, do apps/web/scripts/narration-list.ts sinh ra).
Đầu ra: <out>/vi/<id>.mp3 và <out>/manifest.json (danh sách id đã có audio).
Chạy lại an toàn: câu đã có file sẽ được bỏ qua.

    uv run --project /Volumes/DATA/TTS python scripts/tts/generate.py texts.jsonl out --voice "Mai Anh"
"""
import argparse, json, subprocess, sys, time
from pathlib import Path

FILTERS = (
    # cắt khoảng lặng đầu/cuối, chuẩn hoá âm lượng cho đều giữa các câu
    "silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
    "silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
    "apad=pad_dur=0.15,loudnorm=I=-16:TP=-1.5:LRA=11"
)


def encode_mp3(wav_path: Path, mp3_path: Path) -> None:
    tmp = mp3_path.with_suffix(".tmp.mp3")
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(wav_path),
         "-af", FILTERS, "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "64k", str(tmp)],
        check=True,
    )
    tmp.rename(mp3_path)


def write_manifest(out: Path, voice: str) -> int:
    ids = sorted(p.stem for p in (out / "vi").glob("*.mp3") if not p.name.endswith(".tmp.mp3"))
    (out / "manifest.json").write_text(
        json.dumps({"version": int(time.time()), "voice": voice, "vi": ids}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    return len(ids)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("texts")
    ap.add_argument("out")
    ap.add_argument("--voice", default="Mai Anh")
    ap.add_argument("--limit", type=int, default=0, help="chỉ tạo N câu đầu (thử nghiệm)")
    args = ap.parse_args()

    out = Path(args.out)
    (out / "vi").mkdir(parents=True, exist_ok=True)
    items = [json.loads(l) for l in Path(args.texts).read_text(encoding="utf-8").splitlines() if l.strip()]
    todo = [it for it in items if not (out / "vi" / f"{it['id']}.mp3").exists()]
    if args.limit:
        todo = todo[: args.limit]
    print(f"{len(items)} câu, cần tạo {len(todo)}", flush=True)

    if todo:
        from vieneu import Vieneu

        tts = Vieneu()
        wav = out / "_tmp.wav"
        t0, failed = time.time(), []
        for i, it in enumerate(todo, 1):
            try:
                tts.save(tts.infer(it["text"], voice=args.voice), wav)
                encode_mp3(wav, out / "vi" / f"{it['id']}.mp3")
            except Exception as e:  # một câu lỗi không làm dừng cả lượt
                failed.append(it["id"])
                print(f"LỖI {it['id']} {it['text']!r}: {e}", file=sys.stderr, flush=True)
            if i % 25 == 0 or i == len(todo):
                el = time.time() - t0
                print(f"[{i}/{len(todo)}] {el/60:.1f} phút, còn ~{el/i*(len(todo)-i)/60:.0f} phút", flush=True)
            if i % 200 == 0:
                write_manifest(out, args.voice)
        wav.unlink(missing_ok=True)
        if failed:
            print(f"{len(failed)} câu lỗi: {failed}", file=sys.stderr)

    print(f"manifest: {write_manifest(out, args.voice)} file", flush=True)


if __name__ == "__main__":
    main()
