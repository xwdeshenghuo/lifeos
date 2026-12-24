import { describe, expect, it } from 'vitest';
import { MemoryDocumentStore, PartitionStore, fixedClock } from '@lifeos/kernel';
import type { EvidenceDraft, EvidenceRecord } from './evidence.js';
import { gradeFromAttempt } from './evidence.js';
import type { MemoryRecord, SrsAlgorithm } from './memory.js';
import { MemoryReviewService } from './review.js';
import { MASTERY_BAND_LABELS, chooseEvidenceGap, summarizeMastery } from './adaptive.js';
import type { EvidenceKind } from './content.js';

const clock = fixedClock('2026-01-01T00:00:00.000Z');

const fakeSrs: SrsAlgorithm = {
  id: 'fake',
  version: '1',
  async createState() {
    return { reps: 0 };
  },
  async review({ state, grade, now }) {
    const reps = (state as { reps: number }).reps + 1;
    const days = grade === 'again' ? 1 : 5;
    return {
      state: { reps },
      dueAt: new Date(Date.parse(now) + days * 86_400_000).toISOString(),
      intervalDays: days,
      stability: grade === 'again' ? 1 : 10
    };
  }
};

function draft(overrides: Partial<EvidenceDraft> = {}): EvidenceDraft {
  return {
    itemIds: ['v1'],
    skill: 'recognition',
    outcome: 'correct',
    grade: 'good',
    at: '2026-01-01T00:00:00.000Z',
    source: 'lesson',
    ...overrides
  };
}

function evidence(kind: EvidenceKind, outcome: EvidenceRecord['outcome'] = 'correct', item = 'v1'): EvidenceRecord {
  return {
    id: `${kind}-${outcome}-${Math.random()}`,
    itemIds: [item],
    skill: kind,
    outcome,
    grade: 'good',
    at: '2026-01-01T00:00:00.000Z',
    source: 'lesson'
  };
}

function memory(itemId = 'v1', stability = 30): MemoryRecord {
  return {
    itemId,
    algorithmId: 'fake',
    algorithmVersion: '1',
    state: {},
    dueAt: '2026-01-01T00:00:00.000Z',
    stability,
    lastReviewedAt: '2026-01-01T00:00:00.000Z',
    reviewCount: 1,
    lapses: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };
}

describe('memory review projection', () => {
  it('turns one evidence record into one memory record per item', async () => {
    const service = new MemoryReviewService(
      fakeSrs,
      new PartitionStore<MemoryRecord>(new MemoryDocumentStore(), 'memory', 1, clock),
      clock
    );
    const records = await service.recordEvidence(draft({ itemIds: ['v1', 'v2'] }));
    expect(records.map((record) => record.itemId)).toEqual(['v1', 'v2']);
    for (const record of records) {
      expect(record.algorithmId).toBe('fake');
      expect(record.reviewCount).toBe(1);
      expect(record.dueAt).toBe('2026-01-06T00:00:00.000Z');
      expect(record.stability).toBe(10);
    }
  });

  it('keeps lapses and failed reviews, and ignores evidence without items', async () => {
    const service = new MemoryReviewService(
      fakeSrs,
      new PartitionStore<MemoryRecord>(new MemoryDocumentStore(), 'memory', 1, clock),
      clock
    );
    await service.recordEvidence(draft());
    const afterFailure = await service.recordEvidence(
      draft({ grade: 'again', outcome: 'incorrect', at: '2026-01-02T00:00:00.000Z' })
    );
    expect(afterFailure[0]?.lapses).toBe(1);
    expect(afterFailure[0]?.reviewCount).toBe(2);
    expect(afterFailure[0]?.dueAt).toBe('2026-01-03T00:00:00.000Z');
    expect(await service.dueItems('2026-01-02T12:00:00.000Z')).toHaveLength(0);
    expect(await service.dueItems('2026-01-03T00:00:00.000Z')).toHaveLength(1);

    expect(await service.recordEvidence(draft({ itemIds: [] }))).toEqual([]);
  });
});

describe('evidence-shaped mastery', () => {
  it('never grants production mastery from recognition alone', () => {
    const recognitionOnly = summarizeMastery('v1', [evidence('recognition')], memory());
    expect(recognitionOnly.band).toBe('recognized');
    expect(recognitionOnly.counts.production).toBe(0);
    expect(MASTERY_BAND_LABELS[recognitionOnly.band]).toBe('Dikenal');
  });

  it('requires production and decides stickiness from stability plus transfer', () => {
    const productionOnly = summarizeMastery('v1', [evidence('production')], memory('v1', 5));
    expect(productionOnly.band).toBe('can');

    const sticky = summarizeMastery(
      'v1',
      [evidence('production'), evidence('production'), evidence('transfer')],
      memory('v1', 30)
    );
    expect(sticky.band).toBe('sticky');

    const lowStability = summarizeMastery(
      'v1',
      [evidence('production'), evidence('production'), evidence('transfer')],
      memory('v1', 10)
    );
    expect(lowStability.band).toBe('can');
  });

  it('chooses the missing evidence kind instead of an aggregate score', () => {
    const none = summarizeMastery('v1', [], memory('v1', 0));
    expect(chooseEvidenceGap(none)?.skill).toBe('production');

    const produced = summarizeMastery('v1', [evidence('production')], memory());
    expect(chooseEvidenceGap(produced)?.skill).toBe('listening');

    const listened = summarizeMastery('v1', [evidence('production'), evidence('listening')], memory());
    expect(chooseEvidenceGap(listened)?.skill).toBe('transfer');

    const transferred = summarizeMastery(
      'v1',
      [evidence('production'), evidence('listening'), evidence('transfer')],
      memory()
    );
    expect(chooseEvidenceGap(transferred)?.skill).toBe('spelling');
  });

  it('grades attempts without relying on UI scoring', () => {
    expect(gradeFromAttempt({ correct: false })).toBe('again');
    expect(gradeFromAttempt({ correct: true })).toBe('good');
    expect(gradeFromAttempt({ correct: true, hintUsed: true })).toBe('hard');
    expect(gradeFromAttempt({ correct: true, attempts: 2 })).toBe('hard');
    expect(gradeFromAttempt({ correct: true, fast: true })).toBe('easy');
  });
});
