import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import manifest from './lesson-audio-manifest.json';
import { lessonAudioSrc } from './lesson-audio.js';

describe('optional lesson static audio', () => {
  it('has a real file for every manifest entry', () => {
    const publicRoot = fileURLToPath(new URL('../public', import.meta.url));
    const entries = Object.entries(manifest);
    expect(entries.length).toBeGreaterThan(500);
    for (const [key, src] of entries) {
      expect(existsSync(resolve(publicRoot, src)), key).toBe(true);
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
