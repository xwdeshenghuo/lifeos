import { isJsonValue, type JsonValue } from './json.js';
import type { Clock } from './time.js';

export interface DataRecord<T = JsonValue> {
  partition: string;
  id: string;
  schemaVersion: number;
  updatedAt: string;
  data: T;
}

export type DataOperation =
  | { type: 'put'; record: DataRecord }
  | { type: 'delete'; partition: string; id: string };

/**
 * The only persistence contract the Life OS kernel knows.
 * The canonical encoded form is JSON; IndexedDB / localStorage / in-memory are adapters.
 */
export interface DocumentStore {
  get(partition: string, id: string): Promise<DataRecord | undefined>;
  list(partition: string): Promise<DataRecord[]>;
  listPartitions(): Promise<string[]>;
  put(record: DataRecord): Promise<void>;
  delete(partition: string, id: string): Promise<void>;
  /** Apply all operations as one unit. */
  batch(operations: DataOperation[]): Promise<void>;
}

export interface PartitionDescriptor {
  id: string;
  owner: string;
  schemaVersion: number;
}

export interface PartitionMigration {
  partition: string;
  fromVersion: number;
  toVersion: number;
  migrate(records: DataRecord[]): DataRecord[] | Promise<DataRecord[]>;
}

export const CORE_PARTITION_SESSIONS = 'core.sessions';
export const CORE_PARTITION_JOURNAL = 'core.journal';

export const CORE_PARTITIONS: PartitionDescriptor[] = [
  { id: CORE_PARTITION_SESSIONS, owner: 'core', schemaVersion: 1 },
  { id: CORE_PARTITION_JOURNAL, owner: 'core', schemaVersion: 1 }
];

export class PartitionStore<T = JsonValue> {
  constructor(
    private readonly store: DocumentStore,
    readonly partition: string,
    private readonly schemaVersion: number,
    private readonly clock: Clock
  ) {}

  async get(id: string): Promise<DataRecord<T> | undefined> {
    return (await this.store.get(this.partition, id)) as DataRecord<T> | undefined;
  }

  async list(): Promise<DataRecord<T>[]> {
    return (await this.store.list(this.partition)) as DataRecord<T>[];
  }

  async put(id: string, data: T): Promise<DataRecord<T>> {
    const record = this.makeRecord(id, data);
    await this.store.put(record as unknown as DataRecord);
    return record;
  }

  async delete(id: string): Promise<void> {
    await this.store.delete(this.partition, id);
  }

  async batch(operations: Array<{ type: 'put'; id: string; data: T } | { type: 'delete'; id: string }>): Promise<void> {
    await this.store.batch(
      operations.map((operation): DataOperation => {
        if (operation.type === 'delete') {
          return { type: 'delete', partition: this.partition, id: operation.id };
        }
        return {
          type: 'put',
          record: this.makeRecord(operation.id, operation.data) as unknown as DataRecord
        };
      })
    );
  }

  private makeRecord(id: string, data: T): DataRecord<T> {
    if (!isJsonValue(data)) {
      throw new TypeError('Partition data must be JSON-compatible (no Date, Map, undefined, or class instances)');
    }
    return {
      partition: this.partition,
      id,
      schemaVersion: this.schemaVersion,
      updatedAt: this.clock.now(),
      data
    };
  }
}

/** Contract test / headless utility. Not a browser persistence adapter. */
export class MemoryDocumentStore implements DocumentStore {
  private readonly records = new Map<string, DataRecord>();

  private key(partition: string, id: string): string {
    return `${partition}\u0000${id}`;
  }

  async get(partition: string, id: string): Promise<DataRecord | undefined> {
    const record = this.records.get(this.key(partition, id));
    return record ? structuredClone(record) : undefined;
  }

  async list(partition: string): Promise<DataRecord[]> {
    return [...this.records.values()]
      .filter((record) => record.partition === partition)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((record) => structuredClone(record));
  }

  async listPartitions(): Promise<string[]> {
    return [...new Set([...this.records.values()].map((record) => record.partition))].sort();
  }

  async put(record: DataRecord): Promise<void> {
    this.records.set(this.key(record.partition, record.id), structuredClone(record));
  }

  async delete(partition: string, id: string): Promise<void> {
    this.records.delete(this.key(partition, id));
  }

  async batch(operations: DataOperation[]): Promise<void> {
    const next = new Map(this.records);
    for (const operation of operations) {
      if (operation.type === 'put') {
        next.set(this.key(operation.record.partition, operation.record.id), structuredClone(operation.record));
      } else {
        next.delete(this.key(operation.partition, operation.id));
      }
    }
    this.records.clear();
    for (const [key, record] of next) {
      this.records.set(key, record);
    }
  }
}
