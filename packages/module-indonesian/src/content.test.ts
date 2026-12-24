import { describe, expect, it } from 'vitest';
import { CourseCatalog, evaluateTask } from '@lifeos/learning';
import { indonesianLanguage } from '@lifeos/language-id';
import { INDONESIAN_COURSE_PACK } from './content.js';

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
