import { beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import {
  MemoryDocumentStore,
  ModuleRegistry,
  PartitionStore,
  fixedClock,
  sequenceIds
} from '@lifeos/kernel';
import type { DataRecord, LifeOsModule, PartitionMigration } from '@lifeos/kernel';
import { BundleService, BundleValidationError } from './bundle.js';
import { DexieDocumentStore } from './dexie-store.js';
import { LocalStorageDocumentStore } from './local-storage-store.js';
import { MigrationError, MigrationRunner } from './migrations.js';

const clock = fixedClock('2026-01-01T00:00:00.000Z');

function record(
  partition: string,
  id: string,
  schemaVersion: number,
  data: unknown,
  updatedAt = '2026-01-01T00:00:00.000Z'
): DataRecord {
  return { partition, id, schemaVersion, updatedAt, data } as DataRecord;
}

function bundle(partitions: Array<{ id: string; schemaVersion: number; records: DataRecord[] }>) {
  return {
    format: 'lifeos.bundle',
    formatVersion: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    generator: { name: 'test', version: '1' },
    partitions
  };
}

function moduleWithMigrations(migrations: PartitionMigration[]): LifeOsModule {
  return {
    manifest: {
      id: 'migrating',
      name: 'Migrating',
      version: '1',
      partitions: [{ id: 'test.migrated', owner: 'migrating', schemaVersion: 3 }]
    },
    migrations
  };
}

describe('migration runner', () => {
  it('applies migrations sequentially as one chain', async () => {
    const runner = new MigrationRunner([
      {
        partition: 'p',
        fromVersion: 1,
        toVersion: 2,
        migrate: (records) =>
          records.map((item) => ({ ...item, data: { ...(item.data as object), stage1: 1 } }))
      },
      {
        partition: 'p',
        fromVersion: 2,
        toVersion: 3,
        migrate: (records) =>
          records.map((item) => ({ ...item, data: { ...(item.data as object), stage2: 2 } }))
      }
    ]);
    const result = await runner.migrate('p', 3, [record('p', 'a', 1, { value: 'x' })]);
    expect(result[0]?.schemaVersion).toBe(3);
    expect(result[0]?.data).toEqual({ value: 'x', stage1: 1, stage2: 2 });
  });

  it('refuses a missing path and a downgrade', async () => {
    const runner = new MigrationRunner([
      { partition: 'p', fromVersion: 1, toVersion: 2, migrate: (records) => records }
    ]);
    await expect(runner.migrate('p', 3, [record('p', 'a', 1, {})])).rejects.toBeInstanceOf(MigrationError);
    await expect(runner.migrate('p', 1, [record('p', 'a', 2, {})])).rejects.toThrow('newer');
  });
});

describe('open bundle boundary', () => {
  it('exports canonical JSON and preserves unknown partitions on import', async () => {
    const source = new MemoryDocumentStore();
    const modules = new ModuleRegistry();
    await new PartitionStore(source, 'unknown.future', 4, clock).put('a', { untouched: true });
    await new PartitionStore(source, 'core.sessions', 1, clock).put('s', { text: 'keep' });

    const service = new BundleService(source, clock, modules, '0.2.0');
    const exported = await service.exportBundle();
    expect(exported.format).toBe('lifeos.bundle');
    expect(exported.formatVersion).toBe(1);
    expect(exported.generator).toEqual({ name: 'LifeOS', version: '0.2.0' });
    expect(exported.partitions.map((partition) => partition.id)).toEqual(['core.sessions', 'unknown.future']);
    expect(exported.partitions.find((partition) => partition.id === 'unknown.future')?.schemaVersion).toBe(4);

    const target = new MemoryDocumentStore();
    const report = await new BundleService(target, clock, modules, '0.2.0').importBundle(exported);
    expect(report.warnings.some((warning) => warning.includes('unknown.future'))).toBe(true);
    expect(await new PartitionStore(target, 'unknown.future', 4, clock).list()).toHaveLength(1);
    expect((await new PartitionStore(target, 'core.sessions', 1, clock).get('s'))?.data).toEqual({ text: 'keep' });
  });

  it('refuses to export records that are not JSON', async () => {
    const source = new MemoryDocumentStore();
    await source.put(record('unknown.bad', 'a', 1, { bad: new Date() }));
    const service = new BundleService(source, clock, new ModuleRegistry(), '0.2.0');
    await expect(service.exportBundle()).rejects.toThrow('non-JSON');
  });

  it('migrates older records on import to the module descriptor version', async () => {
    const modules = new ModuleRegistry();
    modules.register(
      moduleWithMigrations([
        {
          partition: 'test.migrated',
          fromVersion: 1,
          toVersion: 2,
          migrate: (records) =>
            records.map((item) => ({
              ...item,
              data: { ...(item.data as object), doubled: Number((item.data as { value: number }).value) * 2 }
            }))
        },
        {
          partition: 'test.migrated',
          fromVersion: 2,
          toVersion: 3,
          migrate: (records) =>
            records.map((item) => ({
              ...item,
              data: { ...(item.data as object), plusOne: Number((item.data as { doubled: number }).doubled) + 1 }
            }))
        }
      ])
    );
    const target = new MemoryDocumentStore();
    const service = new BundleService(target, clock, modules, '0.2.0');
    const report = await service.importBundle(
      bundle([{ id: 'test.migrated', schemaVersion: 1, records: [record('test.migrated', 'a', 1, { value: 4 })] }])
    );
    const stored = await new PartitionStore(target, 'test.migrated', 3, clock).get('a');
    expect(report.partitions[0]?.schemaVersion).toBe(3);
    expect(stored?.schemaVersion).toBe(3);
    expect(stored?.data).toEqual({ value: 4, doubled: 8, plusOne: 9 });
  });

  it('replaces exactly in replace mode and keeps newer local records in merge mode', async () => {
    const modules = new ModuleRegistry();
    const source = new MemoryDocumentStore();
    const target = new MemoryDocumentStore();
    await new PartitionStore(target, 'unknown.local', 1, clock).put('only-local', { a: 1 });
    const incoming = bundle([
      {
        id: 'unknown.shared',
        schemaVersion: 1,
        records: [
          record('unknown.shared', 'newer-local', 1, { value: 'incoming' }, '2026-01-01T00:00:00.000Z'),
          record('unknown.shared', 'only-incoming', 1, { value: 'incoming' }, '2026-01-01T00:00:00.000Z')
        ]
      }
    ]);

    const mergeTarget = new MemoryDocumentStore();
    await new PartitionStore(mergeTarget, 'unknown.shared', 1, clock).put(
      'newer-local',
      { value: 'local' }
    );
    await mergeTarget.put(
      record('unknown.shared', 'newer-local', 1, { value: 'local' }, '2026-02-01T00:00:00.000Z')
    );
    const mergeService = new BundleService(mergeTarget, clock, modules, '0.2.0');
    const mergeReport = await mergeService.importBundle(incoming);
    expect(mergeReport.mode).toBe('merge');
    expect((await new PartitionStore(mergeTarget, 'unknown.shared', 1, clock).get('newer-local'))?.data).toEqual({
      value: 'local'
    });
    expect((await new PartitionStore(mergeTarget, 'unknown.shared', 1, clock).get('only-incoming'))?.data).toEqual({
      value: 'incoming'
    });

    const replaceService = new BundleService(target, clock, modules, '0.2.0');
    await replaceService.importBundle(incoming, { mode: 'replace' });
    expect(await new PartitionStore(target, 'unknown.local', 1, clock).list()).toHaveLength(0);
    expect(await new PartitionStore(target, 'unknown.shared', 1, clock).list()).toHaveLength(2);
    expect(source).toBeDefined();
  });

  it('rejects malformed bundles without touching the store', async () => {
    const modules = new ModuleRegistry();
    const target = new MemoryDocumentStore();
    await new PartitionStore(target, 'unknown.safe', 1, clock).put('a', { safe: true });
    const service = new BundleService(target, clock, modules, '0.2.0');

    await expect(
      service.importBundle({ ...bundle([]), format: 'something.else' })
    ).rejects.toBeInstanceOf(BundleValidationError);
    await expect(
      service.importBundle(
        bundle([
          {
            id: 'unknown.safe',
            schemaVersion: 1,
            records: [record('wrong.partition', 'a', 1, {})]
          }
        ])
      )
    ).rejects.toThrow('declared under');
    await expect(
      service.importBundle(
        bundle([
          {
            id: 'unknown.safe',
            schemaVersion: 1,
            records: [record('unknown.safe', 'a', 1, { bad: new Date() })]
          }
        ])
      )
    ).rejects.toThrow('non-JSON');
    expect((await new PartitionStore(target, 'unknown.safe', 1, clock).get('a'))?.data).toEqual({ safe: true });
  });

  it('refuses to import data newer than an installed module supports', async () => {
    const modules = new ModuleRegistry();
    modules.register(moduleWithMigrations([]));
    const service = new BundleService(new MemoryDocumentStore(), clock, modules, '0.2.0');
    await expect(
      service.importBundle(
        bundle([
          {
            id: 'test.migrated',
            schemaVersion: 4,
            records: [record('test.migrated', 'a', 4, { future: true })]
          }
        ])
      )
    ).rejects.toThrow('newer than this app supports');
  });
});

describe('storage adapters', () => {
  const dbNames: string[] = [];
  beforeEach(() => {
    dbNames.length = 0;
  });

  it('round-trips through IndexedDB and batches atomically', async () => {
    const name = `lifeos-test-${sequenceIds('db').create()}`;
    dbNames.push(name);
    const store = await DexieDocumentStore.open(name);
    await store.put(record('p', 'a', 1, { n: 1 }));
    expect((await store.get('p', 'a'))?.data).toEqual({ n: 1 });
    await store.batch([
      { type: 'put', record: record('p', 'b', 1, { n: 2 }) },
      { type: 'delete', partition: 'p', id: 'a' }
    ]);
    expect(await store.list('p')).toHaveLength(1);
    expect((await store.list('p'))[0]?.id).toBe('b');
    expect(await store.listPartitions()).toContain('p');
    store.close();
  });

  it('works with the localStorage-shaped fallback', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key)
    };
    const store = new LocalStorageDocumentStore(storage);
    await store.put(record('p', 'a', 1, { n: 1 }));
    await store.put(record('p', 'b', 2, { n: 2 }));
    expect(await store.list('p')).toHaveLength(2);
    await store.delete('p', 'a');
    expect(await store.listPartitions()).toEqual(['p']);
    expect((await store.get('p', 'b'))?.schemaVersion).toBe(2);
  });
});
