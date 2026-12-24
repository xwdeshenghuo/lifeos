import { describe, expect, it } from 'vitest';
import type { CoursePack, EvidenceKind, Lesson, Task } from './content.js';
import type { EvidenceRecord } from './evidence.js';
import type { MemoryRecord } from './memory.js';
import { CourseCatalog } from './catalog.js';
import { AdaptiveEngine } from './adaptive.js';

function task(id: string, skill: EvidenceKind): Task {
  return {
    id,
    type: 'type',
    itemIds: ['v1'],
    evidence: skill,
    prompt: id,
    answer: ['x'],
    why: 'why'
  } as Task;
}

function fixtureCatalog(): CourseCatalog {
  const lesson = {
    id: 1,
    slug: 'fixture',
    anchor: 'test',
    place: 'Test',
    placeZh: '测试',
    title: 'Fixture',
    titleZh: '测试',
    subtitle: 'subtitle',
    minutes: 5,
    canDo: ['x'],
    hook: { idn: 'x', zh: 'x' },
    dialogue: [],
    vocab: [{ id: 'v1', idn: 'satu', zh: '一', kind: 'word', contexts: [{ idn: 'satu', zh: '一' }] }],
    patterns: [
      {
        id: 'p1',
        label: 'p',
        pattern: 'p',
        zh: 'p',
        explain: 'p',
        examples: [{ idn: 'p', zh: 'p' }]
      }
    ],
    bongkar: {
      sentence: 'satu',
      zh: '一',
      blocks: [{ text: 'satu', role: 'quantity', roleZh: '数量' }],
      why: 'why'
    },
    lab: { kind: 'slots', title: 'Lab', frames: [] },
    ear: [task('ear1', 'listening')],
    produce: [task('prod1', 'production')],
    transfer: [task('tr1', 'transfer')],
    exit: []
  } as unknown as Lesson;
  const pack = {
    id: 'test',
    language: 'id',
    version: '1',
    schemaVersion: 1,
    lessons: [lesson]
  } as CoursePack;
  return new CourseCatalog(pack);
}

function evidence(kind: EvidenceKind): EvidenceRecord {
  return {
    id: kind,
    itemIds: ['v1'],
    skill: kind,
    outcome: 'correct',
    grade: 'good',
    at: '2026-01-01T00:00:00.000Z',
    source: 'lesson'
  };
}

function dueMemory(itemId = 'v1'): MemoryRecord {
  return {
    itemId,
    algorithmId: 'fake',
    algorithmVersion: '1',
    state: {},
    dueAt: '2026-01-01T00:00:00.000Z',
    stability: 10,
    lastReviewedAt: '2026-01-01T00:00:00.000Z',
    reviewCount: 1,
    lapses: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };
}

describe('adaptive review task selection', () => {
  const adaptive = new AdaptiveEngine(fixtureCatalog());

  it('prefers production for an item evidenced only by recognition', () => {
    const selection = adaptive.selectReviewTasks({
      dueItems: [dueMemory()],
      evidence: [evidence('recognition')]
    });
    expect(selection).toHaveLength(1);
    expect(selection[0]?.occurrence.task.id).toBe('prod1');
    expect(selection[0]?.gap?.skill).toBe('production');
  });

  it('asks for listening once production exists, then transfer', () => {
    const afterProduction = adaptive.selectReviewTasks({
      dueItems: [dueMemory()],
      evidence: [evidence('production')]
    });
    expect(afterProduction[0]?.occurrence.task.id).toBe('ear1');

    const afterListening = adaptive.selectReviewTasks({
      dueItems: [dueMemory()],
      evidence: [evidence('production'), evidence('listening')]
    });
    expect(afterListening[0]?.occurrence.task.id).toBe('tr1');
  });

  it('does not schedule work for items without tasks', () => {
    const missing = dueMemory('unknown-item');
    expect(adaptive.selectReviewTasks({ dueItems: [missing], evidence: [] })).toEqual([]);
  });

  it('can limit a session without turning it into a backlog', () => {
    expect(
      adaptive.selectReviewTasks({
        dueItems: [dueMemory('v1')],
        evidence: [evidence('production')],
        limit: 0
      })
    ).toEqual([]);
  });
});
