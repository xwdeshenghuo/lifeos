"""Check generated audio with local ASR.

This is a technical check, not a replacement for a human listening pass. It
catches silence, missing files, wrong language, and gross pronunciation errors.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys

import numpy as np
import soundfile as sf
import soxr
from faster_whisper import WhisperModel

ROOT = pathlib.Path(__file__).resolve().parents[1]
COURSE_PATH = ROOT / "packages" / "module-indonesian" / "content" / "listening" / "course.json"
OUTPUT_ROOT = ROOT / "apps" / "web" / "public" / "audio" / "listening"
REPORT_PATH = ROOT / "artifacts" / "audio-asr-report.txt"


NUMBER_WORDS = {
    "dua puluh ribu": "20000",
    "lima belas ribu": "15000",
    "sepuluh ribu": "10000",
    "tujuh ribu": "7000",
    "lima ribu": "5000",
    "dua puluh": "20",
    "lima belas": "15",
    "sepuluh": "10",
    "sembilan": "9",
    "delapan": "8",
    "tujuh": "7",
    "enam": "6",
    "lima": "5",
    "empat": "4",
    "tiga": "3",
    "dua": "2",
    "satu": "1",
}


def normalize(text: str) -> str:
    """Compare content, not ASR spacing or number formatting.

    Whisper often writes ``5.000`` for ``lima ribu`` and ``dimana`` for
    ``di mana``. Those are formatting differences, not pronunciation failures.
    The report still flags real word changes.
    """
    text = text.lower()
    for word, value in NUMBER_WORDS.items():
        text = re.sub(rf"\b{word}\b", value, text)
    text = re.sub(r"(\d+)\s*ribu\b", lambda match: str(int(match.group(1)) * 1000), text)
    return re.sub(r"[^\w\u4e00-\u9fff]", "", text)


def transcribe(model: WhisperModel, path: pathlib.Path, language: str) -> str:
    audio, sample_rate = sf.read(str(path), dtype="float32")
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    audio = soxr.resample(audio, sample_rate, 16000)
    segments, _ = model.transcribe(
        np.asarray(audio, dtype=np.float32),
        language=language,
        beam_size=5,
        vad_filter=False,
    )
    return "".join(segment.text for segment in segments).strip()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="small")
    parser.add_argument("--language", choices=["all", "id", "zh"], default="id")
    parser.add_argument("--strict", action="store_true")
    args = parser.parse_args()

    course = json.loads(COURSE_PATH.read_text(encoding="utf-8"))
    model = WhisperModel(args.model, device="cpu", compute_type="int8")
    rows: list[str] = []
    failures = 0
    checked = 0
    for episode in course["episodes"]:
        for section in episode["sections"]:
            for cue in section["cues"]:
                if args.language != "all" and cue["lang"] != args.language:
                    continue
                path = OUTPUT_ROOT / episode["id"] / f"{cue['id']}.mp3"
                checked += 1
                if not path.exists():
                    rows.append(f"MISSING {path.relative_to(ROOT)}")
                    failures += 1
                    continue
                language = "zh" if cue["lang"] == "zh" else "id"
                try:
                    heard = transcribe(model, path, language)
                except Exception as error:  # noqa: BLE001
                    rows.append(f"ERROR {episode['id']}/{cue['id']} {error}")
                    failures += 1
                    continue
                expected = normalize(cue["text"])
                actual = normalize(heard)
                if actual != expected:
                    failures += 1
                    rows.append(
                        f"MISMATCH {episode['id']}/{cue['id']} ({cue['lang']})\n"
                        f"  expected: {cue['text']}\n"
                        f"  heard:    {heard}\n"
                    )
    report = "\n".join(rows) if rows else "All checked cues matched.\n"
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(report, encoding="utf-8")
    print(f"checked={checked} mismatches={failures} report={REPORT_PATH}")
    return 1 if args.strict and failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
