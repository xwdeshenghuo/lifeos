import {
  PartitionStore,
  type Clock,
  type DocumentStore,
  type IdFactory
} from '@lifeos/kernel';
import type { EvidenceDraft, EvidenceRecord } from '@lifeos/learning';

export const EVIDENCE_PARTITION = 'module.indonesian.evidence';

/** Append-only canonical history. The UI may be replaced; these records remain. */
export class EvidenceRecorder {
  private readonly store: PartitionStore<EvidenceRecord>;

  constructor(
    store: DocumentStore,
    private readonly clock: Clock,
    private readonly ids: IdFactory
  ) {
    this.store = new PartitionStore<EvidenceRecord>(store, EVIDENCE_PARTITION, 1, clock);
  }

  async record(draft: EvidenceDraft): Promise<EvidenceRecord> {
    const record = Object.fromEntries(
      Object.entries({
        ...draft,
        id: this.ids.create('evidence'),
        itemIds: [...draft.itemIds]
      }).filter(([, value]) => value !== undefined)
    ) as unknown as EvidenceRecord;
    await this.store.put(record.id, record);
    return record;
  }

  async list(): Promise<EvidenceRecord[]> {
    const records = await this.store.list();
    return records
      .map((record) => record.data)
      .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  }

  async listByItem(itemId: string): Promise<EvidenceRecord[]> {
    return (await this.list()).filter((record) => record.itemIds.includes(itemId));
  }
}

export const EVIDENCE_PARTITION_OWNER = 'indonesian';
export const EVIDENCE_PARTITION_VERSION = 1;
