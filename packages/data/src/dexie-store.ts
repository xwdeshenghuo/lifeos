import Dexie, { type Table } from 'dexie';
import type { DataOperation, DataRecord, DocumentStore } from '@lifeos/kernel';

class LifeOsDatabase extends Dexie {
  records!: Table<DataRecord, [string, string]>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      records: '[partition+id], partition, updatedAt'
    });
  }
}

/**
 * IndexedDB adapter. The database is never the source of truth for export:
 * data is copied through the open, versioned JSON bundle format.
 */
export class DexieDocumentStore implements DocumentStore {
  constructor(private readonly db: LifeOsDatabase) {}

  static async open(name = 'lifeos'): Promise<DexieDocumentStore> {
    const db = new LifeOsDatabase(name);
    await db.open();
    return new DexieDocumentStore(db);
  }

  async get(partition: string, id: string): Promise<DataRecord | undefined> {
    return this.db.records.get([partition, id]);
  }

  async list(partition: string): Promise<DataRecord[]> {
    return this.db.records.where('partition').equals(partition).sortBy('id');
  }

  async listPartitions(): Promise<string[]> {
    const keys = await this.db.records.orderBy('partition').uniqueKeys();
    return (keys as string[]).sort();
  }

  async put(record: DataRecord): Promise<void> {
    await this.db.records.put(record);
  }

  async delete(partition: string, id: string): Promise<void> {
    await this.db.records.delete([partition, id]);
  }

  async batch(operations: DataOperation[]): Promise<void> {
    await this.db.transaction('rw', this.db.records, async () => {
      for (const operation of operations) {
        if (operation.type === 'put') {
          await this.db.records.put(operation.record);
        } else {
          await this.db.records.delete([operation.partition, operation.id]);
        }
      }
    });
  }

  close(): void {
    this.db.close();
  }
}
