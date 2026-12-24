import type { EvidenceKind } from './content.js';
import type { EvidenceRecord } from './evidence.js';
import type { MemoryRecord } from './memory.js';
import type { CourseCatalog, TaskOccurrence } from './catalog.js';

export type MasteryBand = 'new' | 'recognized' | 'can' | 'sticky';

export const MASTERY_BAND_LABELS: Record<MasteryBand, string> = {
  new: 'Baru',
  recognized: 'Dikenal',
  can: 'Bisa',
  sticky: 'Lengket'
};

export interface MasterySummary {
  itemId: string;
  band: MasteryBand;
  counts: Record<EvidenceKind, number>;
  totalCorrect: number;
  stabilityDays: number | null;
}

const EMPTY_COUNTS = (): Record<EvidenceKind, number> => ({
  recognition: 0,
  listening: 0,
  production: 0,
  spelling: 0,
  transfer: 0,
  scene: 0
});

/**
 * Mastery is evidence-shaped, not a percentage. Recognition alone can never
 * reach the production bands, and a high MCQ score cannot bypass production.
 */
export function summarizeMastery(
  itemId: string,
  evidence: readonly EvidenceRecord[],
  memory?: MemoryRecord
): MasterySummary {
  const counts = EMPTY_COUNTS();
  let totalCorrect = 0;
  for (const record of evidence) {
    if (!record.itemIds.includes(itemId) || record.outcome !== 'correct') continue;
    counts[record.skill] += 1;
    totalCorrect += 1;
  }

  const stabilityDays = memory?.stability ?? null;
  let band: MasteryBand = 'new';
  if (totalCorrect > 0) {
    band = 'recognized';
    if (counts.production >= 1) {
      band = 'can';
    }
    if (
      stabilityDays !== null &&
      stabilityDays >= 21 &&
      counts.production >= 2 &&
      (counts.transfer >= 1 || counts.production >= 3)
    ) {
      band = 'sticky';
    }
  }

  return { itemId, band, counts, totalCorrect, stabilityDays };
}

export interface EvidenceGap {
  skill: EvidenceKind;
  reason: string;
}

export function chooseEvidenceGap(summary: MasterySummary): EvidenceGap | null {
  if (summary.counts.production === 0) {
    return { skill: 'production', reason: '看懂/听懂还不够，需要自己产出。' };
  }
  if (summary.counts.listening === 0) {
    return { skill: 'listening', reason: '还需要在只听不看的情况下识别。' };
  }
  if (summary.counts.transfer === 0) {
    return { skill: 'transfer', reason: '还需要在换场景后使用。' };
  }
  if (summary.counts.spelling === 0) {
    return { skill: 'spelling', reason: '补一次拼写或数值输入。' };
  }
  return null;
}

export interface ReviewCandidate {
  itemId: string;
  dueAt: string;
  gap: EvidenceGap | null;
  occurrence: TaskOccurrence;
}

/**
 * Chooses one task for each due item, preferring the evidence skill the learner
 * is missing. It never uses an item's total score to decide what to practice.
 */
export class AdaptiveEngine {
  constructor(private readonly catalog: CourseCatalog) {}

  summarize(itemId: string, evidence: readonly EvidenceRecord[], memory?: MemoryRecord): MasterySummary {
    return summarizeMastery(itemId, evidence, memory);
  }

  selectReviewTasks(input: {
    dueItems: readonly MemoryRecord[];
    evidence: readonly EvidenceRecord[];
    limit?: number;
  }): ReviewCandidate[] {
    const limit = input.limit ?? 10;
    const selected: ReviewCandidate[] = [];
    const usedTasks = new Set<string>();

    for (const memory of [...input.dueItems].sort((a, b) => a.dueAt.localeCompare(b.dueAt))) {
      if (selected.length >= limit) break;
      const summary = summarizeMastery(memory.itemId, input.evidence, memory);
      const gap = chooseEvidenceGap(summary);
      const occurrences = this.catalog.tasksForItem(memory.itemId);
      const preferred = gap
        ? occurrences.find((occurrence) => occurrence.task.evidence === gap.skill)
        : undefined;
      const fallback = occurrences.find((occurrence) => !usedTasks.has(occurrence.task.id));
      const occurrence = preferred && !usedTasks.has(preferred.task.id) ? preferred : fallback;
      if (!occurrence) continue;
      usedTasks.add(occurrence.task.id);
      selected.push({ itemId: memory.itemId, dueAt: memory.dueAt, gap, occurrence });
    }
    return selected;
  }
}
