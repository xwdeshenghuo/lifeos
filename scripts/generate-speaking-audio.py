"""Generate only the new inline prompts used by the optional speaking path.

Model and response audio is reused from the listening course, so this script
usually produces just a handful of files. It never generates or scores a
learner response.
"""

from __future__ import annotations

import asyncio
import json
import pathlib
import sys

try:
    import edge_tts
except ImportError as exc:  # pragma: no cover - build helper
    raise SystemExit("Install edge-tts first, e.g. `python -m pip install edge-tts`.") from exc

ROOT = pathlib.Path(__file__).resolve().parents[1]
COURSE_PATH = ROOT / "packages" / "module-indonesian" / "content" / "speaking" / "course.json"
OUTPUT_ROOT = ROOT / "apps" / "web" / "public" / "audio" / "speaking"

VOICES = {
    "female": "id-ID-GadisNeural",
    "male": "id-ID-ArdiNeural",
    "zh-female": "zh-CN-XiaoxiaoNeural",
    "zh-male": "zh-CN-YunxiNeural",
}
RATES = {
    "female": "-8%",
    "male": "-8%",
    "zh-female": "-5%",
    "zh-male": "-5%",
}


async def synthesize(text: str, voice: str, output: pathlib.Path) -> None:
    last_error: Exception | None = None
    for attempt in range(4):
        try:
            communicate = edge_tts.Communicate(text, VOICES[voice], rate=RATES[voice])
            await communicate.save(str(output))
            if output.exists() and output.stat().st_size > 0:
                return
            raise RuntimeError("empty audio file")
        except Exception as error:  # noqa: BLE001 - retry provider/network failures
            last_error = error
            if attempt < 3:
                await asyncio.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"could not synthesize {output.name}: {last_error}")


async def main() -> int:
    course = json.loads(COURSE_PATH.read_text(encoding="utf-8"))
    jobs: list[tuple[str, str, pathlib.Path]] = []
    for episode in course["episodes"]:
        for item in episode["items"]:
            prompt = item.get("prompt")
            if not prompt:
                continue
            output = OUTPUT_ROOT / episode["id"] / f"{item['id']}-prompt.mp3"
            output.parent.mkdir(parents=True, exist_ok=True)
            jobs.append((prompt["text"], prompt["voice"], output))

    results = await asyncio.gather(
        *(synthesize(text, voice, output) for text, voice, output in jobs),
        return_exceptions=True,
    )
    failures = [error for error in results if isinstance(error, Exception)]
    print(f"generated={len(jobs) - len(failures)} total={len(jobs)} failures={len(failures)}")
    for failure in failures:
        print(f"  {failure}", file=sys.stderr)
    if failures:
        return 1

    keep = {output.resolve() for _, _, output in jobs}
    removed = 0
    for path in OUTPUT_ROOT.rglob("*.mp3"):
        if path.resolve() not in keep:
            path.unlink()
            removed += 1
    print(f"pruned={removed}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
