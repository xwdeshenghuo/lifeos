import { z } from 'zod';
import {
  CORE_PARTITIONS,
  isJsonValue,
  type Clock,
  type DataOperation,
  type DataRecord,
  type DocumentStore,
  type ModuleRegistry,
  type PartitionDescriptor
} from '@lifeos/kernel';
import { MigrationRunner } from './migrations.js';

export const BUNDLE_FORMAT = 'lifeos.bundle';
export const BUNDLE_FORMAT_VERSION = 1;

const dataRecordSchema = z.object({
  partition: z.string().min(1),
  id: z.string().min(1),
  schemaVersion: z.number().int().positive(),
  updatedAt: z.string().min(1),
  data: z.unknown()
});

const bundleSchema = z.object({
  format: z.literal(BUNDLE_FORMAT),
  formatVersion: z.number().int().positive(),
  exportedAt: z.string().min(1),
  generator: z.object({
    name: z.string().min(1),
    version: z.string().min(1)
  }),
  partitions: z.array(
    z.object({
      id: z.string().min(1),
      owner: z.string().optional(),
      schemaVersion: z.number().int().positive(),
      records: z.array(dataRecordSchema)
    })
  )
});

export interface BundlePartition {
  id: string;
  owner?: string;
  schemaVersion: number;
  records: DataRecord[];
}

export interface LifeOsBundle {
  format: typeof BUNDLE_FORMAT;
  formatVersion: typeof BUNDLE_FORMAT_VERSION;
  exportedAt: string;
  generator: { name: string; version: string };
  partitions: BundlePartition[];
}

export type ImportMode = 'merge' | 'replace';

export interface ImportOptions {
  /** `replace` restores the bundle exactly and deletes existing data. Default: merge. */
  mode?: ImportMode;
}

export interface ImportedPartition {
  id: string;
  schemaVersion: number;
  recordCount: number;
  known: boolean;
}

export interface ImportReport {
  mode: ImportMode;
  imported: number;
  partitions: ImportedPartition[];
  warnings: string[];
}

export class BundleValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BundleValidationError';
  }
}

/**
 * Open data boundary: export and import are plain JSON, not database dumps.
 * Unknown module partitions are carried through unchanged, so installing or
 * removing a module never silently destroys its history.
 */
export class BundleService {
  private readonly migrations: MigrationRunner;
  private readonly descriptors = new Map<string, PartitionDescriptor>();

  constructor(
    private readonly store: DocumentStore,
    private readonly clock: Clock,
    private readonly modules: ModuleRegistry,
    private readonly appVersion: string
  ) {
    this.migrations = new MigrationRunner(modules.migrations());
    for (const descriptor of [...CORE_PARTITIONS, ...modules.partitions()]) {
      this.descriptors.set(descriptor.id, descriptor);
    }
  }

  async exportBundle(): Promise<LifeOsBundle> {
    const partitionIds = await this.store.listPartitions();
    const partitions: BundlePartition[] = [];

    for (const id of [...partitionIds].sort()) {
      let records = await this.store.list(id);
      const descriptor = this.descriptors.get(id);
      let schemaVersion = descriptor?.schemaVersion ?? Math.max(1, ...records.map((record) => record.schemaVersion));

      if (descriptor) {
        schemaVersion = descriptor.schemaVersion;
        records = await this.migrations.migrate(id, schemaVersion, records);
      }

      partitions.push({
        id,
        owner: descriptor?.owner,
        schemaVersion,
        records: records
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((record) => {
            const data = structuredClone(record.data);
            if (!isJsonValue(data)) {
              throw new BundleValidationError(
                `Record ${record.id} has non-JSON data and cannot be exported`
              );
            }
            return { ...record, data };
          })
      });
    }

    return {
      format: BUNDLE_FORMAT,
      formatVersion: BUNDLE_FORMAT_VERSION,
      exportedAt: this.clock.now(),
      generator: { name: 'LifeOS', version: this.appVersion },
      partitions
    };
  }

  async importBundle(input: unknown, options: ImportOptions = {}): Promise<ImportReport> {
    const bundle = this.parseBundle(input);
    const mode = options.mode ?? 'merge';
    const warnings: string[] = [];
    const existingRecords: DataRecord[] = [];
    if (mode === 'replace' || mode === 'merge') {
      const partitions = await this.store.listPartitions();
      for (const partition of partitions) {
        existingRecords.push(...(await this.store.list(partition)));
      }
    }
    const existingByKey = new Map(
      existingRecords.map((record) => [`${record.partition}\u0000${record.id}`, record])
    );

    const operations: DataOperation[] = [];
    if (mode === 'replace') {
      for (const record of existingRecords) {
        operations.push({ type: 'delete', partition: record.partition, id: record.id });
      }
    }

    const importedPartitions: ImportedPartition[] = [];
    let imported = 0;
    for (const partition of bundle.partitions) {
      const descriptor = this.descriptors.get(partition.id);
      let records = partition.records;

      if (descriptor) {
        if (partition.records.some((record) => record.schemaVersion > descriptor.schemaVersion)) {
          throw new BundleValidationError(
            `Partition ${partition.id} contains data newer than this app supports (v${descriptor.schemaVersion})`
          );
        }
        records = await this.migrations.migrate(partition.id, descriptor.schemaVersion, records);
      } else {
        warnings.push(`Unknown partition preserved without migration: ${partition.id}`);
      }

      for (const record of records) {
        if (mode === 'merge') {
          const existing = existingByKey.get(`${record.partition}\u0000${record.id}`);
          if (existing && existing.updatedAt >= record.updatedAt) {
            continue;
          }
        }
        operations.push({ type: 'put', record });
        imported += 1;
      }

      importedPartitions.push({
        id: partition.id,
        schemaVersion: descriptor?.schemaVersion ?? partition.schemaVersion,
        recordCount: records.length,
        known: Boolean(descriptor)
      });
    }

    if (operations.length > 0) {
      await this.store.batch(operations);
    }

    return {
      mode,
      imported,
      partitions: importedPartitions,
      warnings
    };
  }

  private parseBundle(input: unknown): LifeOsBundle {
    const parsed = bundleSchema.safeParse(input);
    if (!parsed.success) {
      throw new BundleValidationError(parsed.error.issues.map((issue) => issue.message).join('; '));
    }
    if (parsed.data.formatVersion !== BUNDLE_FORMAT_VERSION) {
      throw new BundleValidationError(
        `Unsupported Life OS bundle format v${parsed.data.formatVersion}; this app supports v${BUNDLE_FORMAT_VERSION}`
      );
    }

    const seenPartitions = new Set<string>();
    for (const partition of parsed.data.partitions) {
      if (seenPartitions.has(partition.id)) {
        throw new BundleValidationError(`Duplicate partition in bundle: ${partition.id}`);
      }
      seenPartitions.add(partition.id);
      for (const record of partition.records) {
        if (record.partition !== partition.id) {
          throw new BundleValidationError(
            `Record ${record.id} is declared under ${partition.id} but belongs to ${record.partition}`
          );
        }
        if (!isJsonValue(record.data)) {
          throw new BundleValidationError(`Record ${record.id} has non-JSON data`);
        }
      }
    }

    return parsed.data as LifeOsBundle;
  }
}
