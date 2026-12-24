import manifest from './lesson-audio-manifest.json';

type LessonVoice = 'female' | 'male';
type AudioManifest = Record<string, string>;

const audioMap = manifest as AudioManifest;
let audio: HTMLAudioElement | null = null;
let currentSrc = '';

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function lessonAudioSrc(text: string, voice: LessonVoice = 'female'): string | undefined {
  const normalized = normalizeText(text);
  return audioMap[`${voice}|${normalized}`] ?? audioMap[`female|${normalized}`];
}

/**
 * Play a generated lesson voice. Returns false when no static file exists, so
 * the caller can fall back to the browser voice instead of failing silently.
 */
export function playLessonAudio(text: string, voice: LessonVoice = 'female'): boolean {
  const src = lessonAudioSrc(text, voice);
  if (!src) return false;
  if (!audio) {
    audio = new Audio();
    audio.preload = 'auto';
  }
  if (currentSrc !== src) {
    audio.pause();
    audio.src = src;
    currentSrc = src;
  }
  audio.currentTime = 0;
  void audio.play().catch(() => undefined);
  return true;
}

export function stopLessonAudio(): void {
  audio?.pause();
}
