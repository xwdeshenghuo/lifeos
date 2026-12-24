import type { DataOperation, DataRecord, DocumentStore } from '@lifeos/kernel';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Small fallback adapter for environments without IndexedDB.
 * It is intentionally dumb: one JSON document, no business logic.
 */
export class LocalStorageDocumentStore implements DocumentStore {
  constructor(
    private readonly storage: KeyValueStorage,
    private readonly storageKey = 'lifeos.documents.v1'
  ) {}

  async get(partition: string, id: string): Promise<DataRecord | undefined> {
    return this.read().find((record) => record.partition === partition && record.id === id);
  }

  async list(partition: string): Promise<DataRecord[]> {
    return this.read()
      .filter((record) => record.partition === partition)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  async listPartitions(): Promise<string[]> {
    return [...new Set(this.read().map((record) => record.partition))].sort();
  }

  async put(record: DataRecord): Promise<void> {
    const records = this.read().filter(
      (item) => !(item.partition === record.partition && item.id === record.id)
    );
    records.push(structuredClone(record));
    this.write(records);
  }

  async delete(partition: string, id: string): Promise<void> {
    this.write(
      this.read().filter((record) => !(record.partition === partition && record.id === id))
    );
  }

  async batch(operations: DataOperation[]): Promise<void> {
    let records = this.read();
    for (const operation of operations) {
      if (operation.type === 'put') {
        records = records.filter(
          (record) =>
            !(record.partition === operation.record.partition && record.id === operation.record.id)
        );
        records.push(structuredClone(operation.record));
      } else {
        records = records.filter(
          (record) => !(record.partition === operation.partition && record.id === operation.id)
        );
      }
    }
    this.write(records);
  }

  private read(): DataRecord[] {
    const raw = this.storage.getItem(this.storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Life OS local storage is not an array');
    return parsed as DataRecord[];
  }

  private write(records: DataRecord[]): void {
    this.storage.setItem(this.storageKey, JSON.stringify(records));
  }
}
