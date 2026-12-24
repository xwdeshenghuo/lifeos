import type { Clock, PartitionStore } from '@lifeos/kernel';
import type { EvidenceDraft } from './evidence.js';
import type { MemoryRecord, SrsAlgorithm } from './memory.js';

/**
 * Applies canonical evidence to whatever SRS algorithm is wired in.
 * Evidence is the durable record; memory state is a replaceable projection.
 */
export class MemoryReviewService {
  constructor(
    readonly algorithm: SrsAlgorithm,
    private readonly store: PartitionStore<MemoryRecord>,
    private readonly clock: Clock
  ) {}

  async recordEvidence(evidence: EvidenceDraft | EvidenceDraft[]): Promise<MemoryRecord[]> {
    const drafts = Array.isArray(evidence) ? evidence : [evidence];
    const updated: MemoryRecord[] = [];

    for (const draft of drafts) {
      for (const itemId of [...new Set(draft.itemIds)]) {
        updated.push(await this.applyOne(itemId, draft));
      }
    }
    return updated;
  }

  async get(itemId: string): Promise<MemoryRecord | undefined> {
    return (await this.store.get(itemId))?.data;
  }

  async all(): Promise<MemoryRecord[]> {
    return (await this.store.list()).map((record) => record.data);
  }

  async dueItems(now?: string, limit?: number): Promise<MemoryRecord[]> {
    const at = now ?? this.clock.now();
    const due = (await this.all())
      .filter((record) => record.dueAt <= at)
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt) || a.itemId.localeCompare(b.itemId));
    return limit === undefined ? due : due.slice(0, Math.max(0, limit));
  }

  async dueCount(now?: string): Promise<number> {
    return (await this.dueItems(now)).length;
  }

  private async applyOne(itemId: string, draft: EvidenceDraft): Promise<MemoryRecord> {
    const previous = await this.get(itemId);
    const compatible =
      previous &&
      previous.algorithmId === this.algorithm.id &&
      previous.algorithmVersion === this.algorithm.version;
    const baseState = compatible
      ? previous.state
      : await this.algorithm.createState({ now: draft.at });

    const result = await this.algorithm.review({
      state: baseState,
      grade: draft.grade,
      now: draft.at
    });

    const record: MemoryRecord = {
      itemId,
      algorithmId: this.algorithm.id,
      algorithmVersion: this.algorithm.version,
      state: result.state,
      dueAt: result.dueAt,
      stability: result.stability ?? (compatible ? previous.stability : null),
      lastReviewedAt: draft.at,
      reviewCount: (compatible ? previous.reviewCount : 0) + 1,
      lapses: (compatible ? previous.lapses : 0) + (draft.grade === 'again' ? 1 : 0),
      createdAt: previous?.createdAt ?? draft.at,
      updatedAt: this.clock.now()
    };

    await this.store.put(itemId, record);
    return record;
  }
}
