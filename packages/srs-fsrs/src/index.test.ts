import { describe, expect, it } from 'vitest';
import { FsrsAdapter } from './index.js';

describe('FSRS adapter', () => {
  it('serializes an opaque state, schedules by grade, and supports another review', async () => {
    const adapter = await FsrsAdapter.create();
    expect(adapter.id).toBe('fsrs');
    expect(adapter.version).toBe('fsrs-6');

    const now = '2026-01-01T00:00:00.000Z';
    const initial = await adapter.createState({ now });
    expect(() => JSON.stringify(initial)).not.toThrow();

    const first = await adapter.review({ state: initial, grade: 'good', now });
    expect(Date.parse(first.dueAt)).toBeGreaterThan(Date.parse(now));
    expect(first.intervalDays).toBeGreaterThan(0);
    expect(first.stability).toBeGreaterThan(0);
    expect(JSON.stringify(first.state)).toContain('$lifeos_date');

    const second = await adapter.review({
      state: first.state,
      grade: 'easy',
      now: first.dueAt
    });
    expect(second.dueAt).not.toBe(first.dueAt);
    expect(second.stability).toBeGreaterThanOrEqual(first.stability ?? 0);
  });

  it('can select FSRS-7 without changing the adapter port', async () => {
    const adapter = await FsrsAdapter.create({ version: 'FSRS-7' });
    expect(adapter.version).toBe('fsrs-7');
    const initial = await adapter.createState({ now: '2026-01-01T00:00:00.000Z' });
    const reviewed = await adapter.review({
      state: initial,
      grade: 'good',
      now: '2026-01-01T00:00:00.000Z'
    });
    expect(JSON.stringify(reviewed.state)).toContain('stabilityFast');
    expect(reviewed.intervalDays).toBeGreaterThan(0);
  });
});
