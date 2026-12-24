import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { INDONESIAN_COURSE_PACK } from '@lifeos/module-indonesian';
import manifest from './lesson-audio-manifest.json';
import { lessonAudioSrc } from './lesson-audio.js';

function labSentences(): string[] {
  const sentences: string[] = [];
  for (const lesson of INDONESIAN_COURSE_PACK.lessons) {
    for (const frame of lesson.lab.frames ?? []) {
      const choices = frame.slots.map((slot) => {
        if (slot.fixed !== undefined) return [slot.fixed];
        return (slot.options ?? []).map((option) => option.idn);
      });
      const walk = (index: number, parts: string[]): void => {
        if (index === choices.length) {
          sentences.push(parts.join(' '));
          return;
        }
        for (const choice of choices[index]) walk(index + 1, [...parts, choice]);
      };
      walk(0, []);
    }
  }
  return sentences;
}

describe('optional lesson static audio', () => {
  it('has a real file for every manifest entry', () => {
    const publicRoot = fileURLToPath(new URL('../public', import.meta.url));
    const entries = Object.entries(manifest);
    expect(entries.length).toBeGreaterThan(500);
    for (const [key, src] of entries) {
      expect(existsSync(resolve(publicRoot, src)), key).toBe(true);
    }
  });

  it('covers every lab sentence combination with a static recording', () => {
    const entries = manifest as Record<string, string>;
    const sentences = labSentences();
    expect(sentences.length).toBeGreaterThan(100);
    for (const sentence of sentences) {
      expect(entries[`female|${sentence}`], sentence).toBeDefined();
    }
  });

  it('falls back to the female recording when only one voice exists', () => {
    const entries = manifest as Record<string, string>;
    const femaleOnly = Object.keys(entries).find(
      (key) => key.startsWith('female|') && !(`${key.replace('female|', 'male|')}` in entries)
    );
    if (!femaleOnly) throw new Error('expected at least one female-only lesson line');
    const text = femaleOnly.slice('female|'.length);
    expect(lessonAudioSrc(text, 'male')).toBe(entries[femaleOnly]);
  });
});
