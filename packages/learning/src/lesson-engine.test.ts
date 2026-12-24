import { describe, expect, it } from 'vitest';
import { fixedClock } from '@lifeos/kernel';
import { evaluateTask } from './answer-checker.js';
import type { LanguageEngine } from './language.js';
import { LessonEngine } from './lesson-engine.js';
import type { Lesson, Task } from './content.js';

const language: LanguageEngine = {
  id: 'test',
  language: 'id',
  normalize: (text) => text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(),
  normalizeNumeric: (text) =>
    ({ 'dua puluh lima ribu': '25000', '25.000': '25000', '25000': '25000' })[text.trim()] ?? null,
  tokenize: (text) => text.split(/\s+/).filter(Boolean)
};

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    type: 'type',
    itemIds: ['v1'],
    evidence: 'production',
    prompt: `Prompt ${id}`,
    answer: ['benar'],
    why: 'Because',
    ...overrides
  } as Task;
}

function fixtureLesson(): Lesson {
  return {
    id: 7,
    slug: 'fixture',
    anchor: 'test',
    place: 'Test',
    placeZh: '测试',
    title: 'Fixture',
    titleZh: '测试课',
    subtitle: 'subtitle',
    minutes: 5,
    canDo: ['do it'],
    hook: { idn: 'Saya', zh: '我' },
    dialogue: [],
    vocab: [],
    patterns: [],
    bongkar: {
      sentence: 'Saya',
      zh: '我',
      blocks: [{ text: 'Saya', role: 'subject', roleZh: '谁' }],
      why: 'why'
    },
    lab: { kind: 'slots', title: 'Lab', frames: [] },
    ear: [task('ear-1', { evidence: 'listening' })],
    produce: [task('prod-1', { evidence: 'production' })],
    transfer: [task('transfer-1', { evidence: 'transfer' })],
    exit: [
      task('exit-1', { type: 'build', evidence: 'production', gate: true, tokens: ['benar'] }),
      task('exit-2', { evidence: 'production', gate: true })
    ]
  } as unknown as Lesson;
}

describe('answer checker', () => {
  it('accepts any authored answer after language normalization', () => {
    const result = evaluateTask(
      task('t', { answer: ['Benar!', 'Betul.'] }),
      { kind: 'text', value: '  BENAR ' },
      language
    );
    expect(result.correct).toBe(true);
    expect(result.matchedAnswer).toBe('Benar!');
  });

  it('supports token responses without exposing engine details to the UI', () => {
    const result = evaluateTask(
      task('t', { type: 'build', tokens: ['benar'], answer: ['benar'] }),
      { kind: 'tokens', value: ['benar'] },
      language
    );
    expect(result.correct).toBe(true);
  });

  it('uses the numeric language port for numeric answers', () => {
    const numeric = task('t', {
      numeric: true,
      evidence: 'listening',
      answer: ['25000', 'Rp25.000']
    });
    expect(evaluateTask(numeric, { kind: 'text', value: 'dua puluh lima ribu' }, language).correct).toBe(true);
    expect(evaluateTask(numeric, { kind: 'text', value: '25.000' }, language).correct).toBe(true);
    expect(evaluateTask(numeric, { kind: 'text', value: '20.000' }, language).correct).toBe(false);
  });
});

describe('lesson state machine', () => {
  const clock = fixedClock('2026-01-01T00:00:00.000Z');
  const engine = new LessonEngine(fixtureLesson(), language, clock, 'test-v1');

  it('plays a lesson from reads through production gates', () => {
    let state = engine.createState();
    expect(engine.view(state).step?.kind).toBe('read');

    state = engine.advance(state);
    state = engine.advance(state);
    state = engine.advance(state);
    expect(engine.view(state).step?.id).toBe('ear-1');
    expect(engine.view(state).gate).toBe(false);

    expect(() => engine.advance(state)).toThrow('Answer the task first');
    const wrongEar = engine.submit(state, { kind: 'text', value: 'salah' });
    expect(wrongEar.correct).toBe(false);
    expect(wrongEar.evidence?.grade).toBe('again');
    state = engine.advance(wrongEar.state);

    expect(engine.view(state).step?.id).toBe('prod-1');
    state = engine.skip(state);
    expect(engine.view(state).step?.id).toBe('transfer-1');
    expect(engine.view(state).progressPercent).toBe(63);

    const transfer = engine.submit(state, { kind: 'text', value: 'benar' });
    expect(transfer.evidence?.grade).toBe('good');
    state = engine.advance(transfer.state);

    expect(engine.view(state).step?.id).toBe('exit-1');
    expect(engine.view(state).gate).toBe(true);

    const wrongGate = engine.submit(state, { kind: 'tokens', value: ['salah'] });
    expect(wrongGate.evidence?.grade).toBe('again');
    expect(() => engine.advance(wrongGate.state)).toThrow('gate task');
    state = engine.retry(wrongGate.state);

    const rightGate = engine.submit(state, { kind: 'tokens', value: ['benar'] });
    expect(rightGate.correct).toBe(true);
    expect(rightGate.evidence?.grade).toBe('hard');
    state = engine.advance(rightGate.state);

    expect(engine.view(state).step?.id).toBe('exit-2');
    const last = engine.submit(state, { kind: 'text', value: 'benar' });
    state = engine.advance(last.state);
    expect(state.phase).toBe('completed');
    expect(engine.view(state).completed).toBe(true);
    expect(engine.view(state).progressPercent).toBe(100);
    expect(engine.view(state).step).toBeNull();
  });

  it('forbids skipping a gate and submitting again after a correct answer', () => {
    let state = engine.createState();
    state = engine.advance(engine.advance(engine.advance(state)));
    state = engine.advance(engine.submit(state, { kind: 'text', value: 'salah' }).state);
    state = engine.skip(state);
    state = engine.advance(engine.submit(state, { kind: 'text', value: 'benar' }).state);

    const wrongGate = engine.submit(state, { kind: 'text', value: 'salah' });
    expect(() => engine.skip(wrongGate.state)).toThrow('cannot be skipped');
    state = engine.retry(wrongGate.state);
    const correct = engine.submit(state, { kind: 'tokens', value: ['benar'] });
    expect(() => engine.submit(correct.state, { kind: 'tokens', value: ['benar'] })).toThrow('already answered');
    expect(() => engine.retry(correct.state)).toThrow('correct answer');
  });
});
