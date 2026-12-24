"""Generate static audio for the optional literacy lessons.

The listening course is the primary audio-first path. This helper keeps the
old optional lessons from depending on the browser's speech engine: every
Indonesian text that the lesson UI can speak gets a small static MP3 and a
manifest entry. It uses the same two Indonesian voices as the listening course.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import itertools
import json
import pathlib
import sys

try:
    import edge_tts
except ImportError as exc:  # pragma: no cover - build helper
    raise SystemExit("Install edge-tts first, e.g. `python -m pip install edge-tts`.") from exc

ROOT = pathlib.Path(__file__).resolve().parents[1]
LESSONS_DIR = ROOT / "packages" / "module-indonesian" / "content" / "lessons"
OUTPUT_ROOT = ROOT / "apps" / "web" / "public" / "audio" / "lessons"
MANIFEST_PATH = ROOT / "apps" / "web" / "src" / "lesson-audio-manifest.json"

VOICES = {
    "female": "id-ID-GadisNeural",
    "male": "id-ID-ArdiNeural",
}
RATES = {"female": "-8%", "male": "-8%"}


def collect() -> dict[str, str]:
    texts: dict[str, str] = {}

    def add(text: object, voice: str = "female") -> None:
        if not isinstance(text, str):
            return
        normalized = " ".join(text.split())
        if not normalized:
            return
        texts[f"{voice}|{normalized}"] = normalized

    for path in sorted(LESSONS_DIR.glob("*.json")):
        lesson = json.loads(path.read_text(encoding="utf-8"))
        add(lesson.get("title"))
        add(lesson.get("hook", {}).get("idn"))
        for line in lesson.get("dialogue", []):
            add(line.get("idn"), line.get("voice", "female"))
        for item in lesson.get("vocab", []):
            add(item.get("idn"))
            for context in item.get("contexts", []):
                add(context.get("idn"))
        for pattern in lesson.get("patterns", []):
            for example in pattern.get("examples", []):
                add(example.get("idn"))
        add(lesson.get("bongkar", {}).get("sentence"))
        for variant in lesson.get("variants", []):
            add(variant.get("text"))
        family = lesson.get("wordFamily") or {}
        for form in family.get("forms", []):
            add(form.get("form"))
            add(form.get("example"))
        add(lesson.get("streetNote", {}).get("spoken"))
        for point in lesson.get("pronunciation", {}).get("points", []):
            add(point.get("example"))
        for task in [
            *lesson.get("ear", []),
            *lesson.get("produce", []),
            *lesson.get("transfer", []),
            *lesson.get("exit", []),
        ]:
            add(task.get("audio"), task.get("voice", "female"))
        for frame in (lesson.get("lab") or {}).get("frames", []):
            choices: list[list[str]] = []
            for slot in frame.get("slots", []):
                if slot.get("fixed") is not None:
                    choices.append([slot["fixed"]])
                else:
                    choices.append([option.get("idn") for option in slot.get("options", []) if option.get("idn")])
            for combination in itertools.product(*choices):
                add(" ".join(combination))
    return texts


def output_for(voice: str, text: str) -> tuple[pathlib.Path, str]:
    digest = hashlib.sha1(text.encode("utf-8")).hexdigest()[:16]
    relative = f"audio/lessons/{voice}/{digest}.mp3"
    return OUTPUT_ROOT / voice / f"{digest}.mp3", relative


async def synthesize(
    text: str,
    voice: str,
    output: pathlib.Path,
    force: bool,
    semaphore: asyncio.Semaphore,
) -> bool:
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
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    texts = collect()
    jobs = []
    manifest: dict[str, str] = {}
    for key, text in sorted(texts.items()):
        voice = key.split("|", 1)[0]
        path, relative = output_for(voice, text)
        jobs.append((text, voice, path))
        manifest[key] = relative

    semaphore = asyncio.Semaphore(3)
    results = await asyncio.gather(
        *(synthesize(text, voice, path, args.force, semaphore) for text, voice, path in jobs),
        return_exceptions=True,
    )
    failures = [error for error in results if isinstance(error, Exception)]
    generated = sum(1 for result in results if result is True)
    print(f"generated={generated} total={len(jobs)} failures={len(failures)}")
    for failure in failures:
        print(f"  {failure}", file=sys.stderr)
    if failures:
        return 1

    MANIFEST_PATH.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    keep = set(manifest.values())
    public_root = ROOT / "apps" / "web" / "public"
    removed = 0
    for path in OUTPUT_ROOT.rglob("*.mp3"):
        if path.relative_to(public_root).as_posix() not in keep:
            path.unlink()
            removed += 1
    print(f"manifest={MANIFEST_PATH} entries={len(manifest)} pruned={removed}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
