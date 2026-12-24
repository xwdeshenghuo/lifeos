import { describe, expect, it } from 'vitest';
import {
  MemoryDocumentStore,
  PartitionStore,
  fixedClock,
  isJsonValue,
  sequenceIds
} from './index.js';

describe('kernel records', () => {
  it('stores JSON records through the partition abstraction', async () => {
    const store = new MemoryDocumentStore();
    const partition = new PartitionStore<{ count: number }>(store, 'test.data', 2, fixedClock('2026-01-01T00:00:00.000Z'));

    const created = await partition.put('a', { count: 1 });
    expect(created).toMatchObject({ partition: 'test.data', id: 'a', schemaVersion: 2, data: { count: 1 } });
    expect(await partition.get('a')).toEqual(created);
    expect(await partition.list()).toHaveLength(1);

    await partition.batch([
      { type: 'put', id: 'b', data: { count: 2 } },
      { type: 'delete', id: 'a' }
    ]);
    expect(await partition.list()).toHaveLength(1);
    expect((await partition.get('b'))?.data).toEqual({ count: 2 });
    expect(await partition.get('a')).toBeUndefined();

    await partition.delete('b');
    expect(await partition.list()).toHaveLength(0);
  });

  it('returns isolated copies from the reference store', async () => {
    const store = new MemoryDocumentStore();
    const partition = new PartitionStore<{ tags: string[] }>(store, 'test.isolation', 1, fixedClock('2026-01-01T00:00:00.000Z'));
    const saved = await partition.put('a', { tags: ['one'] });
    saved.data.tags.push('mutated-local');
    expect((await partition.get('a'))?.data.tags).toEqual(['one']);
  });

  it('validates the JSON data contract and produces deterministic ids', () => {
    expect(isJsonValue({ a: [1, 'two', null, true] })).toBe(true);
    expect(isJsonValue({ bad: Number.NaN })).toBe(false);
    expect(isJsonValue({ bad: new Date() })).toBe(false);
    const ids = sequenceIds('test');
    expect([ids.create(), ids.create()]).toEqual(['test_1', 'test_2']);
  });

  it('rejects non-JSON data at the partition write boundary', async () => {
    const partition = new PartitionStore<unknown>(
      new MemoryDocumentStore(),
      'test.invalid',
      1,
      fixedClock('2026-01-01T00:00:00.000Z')
    );
    await expect(partition.put('date', { when: new Date() })).rejects.toThrow('JSON-compatible');
    await expect(partition.put('undefined', { missing: undefined })).rejects.toThrow('JSON-compatible');
  });
});
