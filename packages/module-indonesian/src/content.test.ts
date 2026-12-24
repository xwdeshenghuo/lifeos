import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CourseCatalog, evaluateTask } from '@lifeos/learning';
import { indonesianLanguage } from '@lifeos/language-id';
import { INDONESIAN_COURSE_PACK } from './content.js';
import { INDONESIAN_LISTENING_COURSE } from './listening-content.js';
import { INDONESIAN_SPEAKING_COURSE } from './speaking-content.js';

const catalog = new CourseCatalog(INDONESIAN_COURSE_PACK);
const lessons = INDONESIAN_COURSE_PACK.lessons;
const tasks = lessons.flatMap((lesson) => [
  ...lesson.ear,
  ...lesson.produce,
  ...lesson.transfer,
  ...lesson.exit
]);

describe('Indonesian content pack', () => {
  it('contains only unique, resolvable content ids', () => {
    expect(new Set(lessons.map((lesson) => lesson.id)).size).toBe(lessons.length);
    expect(new Set(lessons.map((lesson) => lesson.slug)).size).toBe(lessons.length);
    expect(new Set(tasks.map((task) => task.id)).size).toBe(tasks.length);
    expect(catalog.listLessons()).toHaveLength(lessons.length);
    for (const task of tasks) {
      for (const itemId of task.itemIds) expect(catalog.getItem(itemId)).toBeDefined();
    }
  });

  it('keeps every lesson anchored to designed practice stages', () => {
    for (const lesson of lessons) {
      expect(lesson.ear.length).toBeGreaterThan(0);
      expect(lesson.produce.length).toBeGreaterThan(0);
      expect(lesson.transfer.length).toBeGreaterThan(0);
      expect(lesson.exit.length).toBeGreaterThanOrEqual(2);
      expect(lesson.exit.filter((task) => task.gate).length).toBeGreaterThanOrEqual(2);
      expect(
        lesson.exit
          .filter((task) => task.gate)
          .every((task) => task.evidence === 'production' || task.evidence === 'transfer')
      ).toBe(true);
      expect(lesson.lab.kind !== 'slots' || (lesson.lab.frames?.length ?? 0) > 0);
    }
  });

  it('accepts each authored answer and rejects an empty answer', () => {
    for (const task of tasks) {
      const accepted = evaluateTask(task, { kind: 'text', value: task.answer[0] ?? '' }, indonesianLanguage);
      expect(accepted.correct, `${task.id} should accept its first answer`).toBe(true);
      const rejected = evaluateTask(task, { kind: 'text', value: '' }, indonesianLanguage);
      expect(rejected.correct, `${task.id} must reject an empty answer`).toBe(false);
    }
  });

  it('keeps choice and listening answers inside the offered choices', () => {
    for (const task of tasks.filter((item) => item.type === 'choose' || item.type === 'listen')) {
      const choiceTexts = new Set(
        (task.choices ?? []).map((choice) => indonesianLanguage.normalize(choice.text))
      );
      expect(
        task.answer.some((answer) => choiceTexts.has(indonesianLanguage.normalize(answer))),
        `${task.id} should include an authored answer among its choices`
      ).toBe(true);
    }
  });

  it('uses a parsable numeric answer for number tasks', () => {
    for (const task of tasks.filter((item) => item.numeric)) {
      expect(task.answer.some((answer) => indonesianLanguage.normalizeNumeric(answer) !== null)).toBe(true);
    }
  });

  it('does not contain the known prompt typo', () => {
    expect(JSON.stringify(INDONESIAN_COURSE_PACK)).not.toContain('正确的是意思');
  });
});

describe('Indonesian audio-first listening course', () => {
  const course = INDONESIAN_LISTENING_COURSE;
  const coreItems = new Map(course.coreItems.map((item) => [item.id, item]));
  const standard = course.episodes.filter((episode) => !episode.optional);
  const allCues = course.episodes.flatMap((episode) =>
    episode.sections.flatMap((section) => section.cues)
  );

  it('adds only a small number of core items at a time and never drops an old one', () => {
    let cumulative: string[] = [];
    const introduced = new Set<string>();
    for (const episode of course.episodes) {
      expect(episode.newItemIds.length, episode.id).toBeLessThanOrEqual(episode.optional ? 4 : 3);
      for (const itemId of episode.newItemIds) {
        expect(coreItems.get(itemId), `${episode.id} introduces unknown item ${itemId}`).toBeDefined();
        expect(introduced.has(itemId), `${episode.id} reintroduces ${itemId}`).toBe(false);
        introduced.add(itemId);
      }
      expect(episode.coreItemIds, `${episode.id} cumulative list`).toEqual([
        ...cumulative,
        ...episode.newItemIds
      ]);
      cumulative = episode.coreItemIds;
    }
    expect(standard).toHaveLength(10);
    expect(cumulative.filter((id) => coreItems.has(id))).toHaveLength(course.coreItems.length);
  });

  it('keeps a cumulative core spine in every episode', () => {
    expect(standard[0].coreItemIds).toEqual(['l1-saya', 'l1-nama', 'l1-dari']);
    expect(standard[9].coreItemIds).toHaveLength(30);
    expect(course.episodes[10].optional).toBe(true);
    expect(course.episodes[10].coreItemIds).toHaveLength(34);
  });

  it('gives every cue a unique id, a voice, and an existing static audio file', () => {
    expect(allCues.length).toBeGreaterThan(150);
    const publicRoot = fileURLToPath(new URL('../../../apps/web/public', import.meta.url));
    for (const episode of course.episodes) {
      const episodeCues = episode.sections.flatMap((section) => section.cues);
      expect(new Set(episodeCues.map((cue) => cue.id)).size, episode.id).toBe(episodeCues.length);
      expect(episode.cueCount, episode.id).toBe(episodeCues.length);
      for (const cue of episodeCues) {
        expect(cue.voice, `${episode.id}/${cue.id}`).toBeTruthy();
        expect(existsSync(resolve(publicRoot, cue.audioSrc)), `${episode.id}/${cue.id} audio`).toBe(true);
      }
      for (const cue of episodeCues.filter((item) => item.lang === 'id')) {
        expect(cue.voice, `${episode.id}/${cue.id} voice`).toMatch(/^(female|male)$/);
      }
      for (const cue of episodeCues.filter((item) => item.lang === 'zh')) {
        expect(cue.voice, `${episode.id}/${cue.id} voice`).toMatch(/^zh-/);
      }
    }
    for (const item of course.coreItems) {
      expect(existsSync(resolve(publicRoot, item.audioSrc)), `${item.id} core audio`).toBe(true);
    }
  });

  it('hears every new core item in its own episode and repeats it', () => {
    for (const episode of course.episodes) {
      const texts = episode.sections
        .flatMap((section) => section.cues)
        .filter((cue) => cue.lang === 'id')
        .map((cue) => cue.text.toLowerCase());
      for (const itemId of episode.newItemIds) {
        const item = coreItems.get(itemId);
        if (!item) throw new Error(`missing core item ${itemId}`);
        expect(
          texts.some((text) => text.includes(item.idn.toLowerCase())),
          `${episode.id} should hear ${item.idn}`
        ).toBe(true);
      }
      const models = episode.sections
        .flatMap((section) => section.cues)
        .filter((cue) => cue.kind === 'model');
      expect(models.length).toBeGreaterThanOrEqual(episode.newItemIds.length > 3 ? 4 : 3);
      expect(models.every((cue) => (cue.repeat ?? 1) >= 2)).toBe(true);
    }
  });
});

describe('Indonesian optional speaking path', () => {
  const course = INDONESIAN_SPEAKING_COURSE;
  const publicRoot = fileURLToPath(new URL('../../../apps/web/public', import.meta.url));

  it('is optional and comes in small groups after listening material', () => {
    expect(course.episodes).toHaveLength(3);
    for (const episode of course.episodes) {
      expect(episode.optional).toBe(true);
      expect(episode.items).toHaveLength(5);
      expect(episode.cueCount).toBe(episode.steps.length);
      expect(episode.sourceEpisodeIds.every((id) => id.startsWith('listen-'))).toBe(true);
      for (const item of episode.items) {
        const steps = episode.steps.filter((step) => step.itemId === item.id);
        if (item.kind === 'shadow') {
          expect(steps.map((step) => step.step)).toEqual(['model']);
        } else if (item.kind === 'respond') {
          expect(steps.map((step) => step.step)).toEqual(['prompt', 'model']);
        } else {
          expect(steps.map((step) => step.step)).toEqual(['prompt', 'model']);
          expect(item.prompt?.lang).toBe('zh');
          expect(item.prompt?.voice).toMatch(/^zh-/);
        }
      }
    }
  });

  it('has a playable static audio file for every prompt and model step', () => {
    for (const episode of course.episodes) {
      for (const step of episode.steps) {
        expect(step.voice, `${episode.id}/${step.id}`).toBeTruthy();
        expect(existsSync(resolve(publicRoot, step.audioSrc)), `${episode.id}/${step.id} audio`).toBe(true);
      }
    }
  });
});
