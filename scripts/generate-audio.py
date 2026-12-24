"""Generate static audio for the audio-first Indonesian course.

The default provider is Edge TTS (natural neural voices). If that service is
unavailable, the listening player can be pointed at Piper-generated files
because the web app only reads the static relative paths. This script is a
build-time helper, not a runtime dependency.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import pathlib
import sys

try:
    import edge_tts
except ImportError as exc:  # pragma: no cover - build helper
    raise SystemExit(
        "Install edge-tts first, e.g. `python -m pip install edge-tts`."
    ) from exc

ROOT = pathlib.Path(__file__).resolve().parents[1]
COURSE_PATH = ROOT / "packages" / "module-indonesian" / "content" / "listening" / "course.json"
OUTPUT_ROOT = ROOT / "apps" / "web" / "public" / "audio" / "listening"

VOICES = {
    "female": "id-ID-GadisNeural",
    "male": "id-ID-ArdiNeural",
    "zh-female": "zh-CN-XiaoxiaoNeural",
    "zh-male": "zh-CN-YunxiNeural",
}

# A little slower than the provider default, but still natural speech.
RATES = {
    "female": "-8%",
    "male": "-8%",
    "zh-female": "-5%",
    "zh-male": "-5%",
}


async def synthesize(text: str, voice: str, output: pathlib.Path, force: bool, semaphore: asyncio.Semaphore) -> bool:
    if output.exists() and output.stat().st_size > 0 and not force:
        return False
    output.parent.mkdir(parents=True, exist_ok=True)
    async with semaphore:
        last_error: Exception | None = None
        for attempt in range(4):
            try:
                communicate = edge_tts.Communicate(text, VOICES[voice], rate=RATES[voice])
                await communicate.save(str(output))
                if output.exists() and output.stat().st_size > 0:
                    return True
                raise RuntimeError("empty audio file")
            except Exception as error:  # noqa: BLE001 - retry provider/network failures
                last_error = error
                if attempt < 3:
                    await asyncio.sleep(1.5 * (attempt + 1))
        raise RuntimeError(f"could not synthesize {output.name}: {last_error}")


async def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="regenerate files that already exist")
    parser.add_argument("--core-items", action="store_true", help="also generate isolated core-item audio")
    args = parser.parse_args()

    course = json.loads(COURSE_PATH.read_text(encoding="utf-8"))
    jobs: list[tuple[str, str, str, pathlib.Path]] = []

    for episode in course["episodes"]:
        for section in episode["sections"]:
            for cue in section["cues"]:
                output = OUTPUT_ROOT / episode["id"] / f"{cue['id']}.mp3"
                jobs.append((cue["text"], cue["voice"], f"{episode['id']}/{cue['id']}", output))

    if args.core_items:
        for item in course["coreItems"]:
            output = OUTPUT_ROOT / "core" / f"{item['id']}.mp3"
            jobs.append((item["idn"], "female", f"core/{item['id']}", output))

    semaphore = asyncio.Semaphore(3)
    results = await asyncio.gather(
        *(synthesize(text, voice, output, args.force, semaphore) for text, voice, _, output in jobs),
        return_exceptions=True,
    )
    failures = [error for error in results if isinstance(error, Exception)]
    generated = sum(1 for result in results if result is True)
    print(f"generated={generated} total={len(jobs)} failures={len(failures)}")
    for failure in failures:
        print(f"  {failure}", file=sys.stderr)
    if failures:
        return 1

    keep = {output.resolve() for _, _, _, output in jobs}
    if not args.core_items:
        keep |= {path.resolve() for path in (OUTPUT_ROOT / "core").glob("*.mp3")}
    removed = 0
    for path in OUTPUT_ROOT.rglob("*.mp3"):
        if path.resolve() not in keep:
            path.unlink()
            removed += 1
    print(f"pruned={removed}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
