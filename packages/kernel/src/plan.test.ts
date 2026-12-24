import { describe, expect, it } from 'vitest';
import {
  ActivitySessionService,
  MemoryDocumentStore,
  ModuleRegistry,
  NextStepPlanner,
  fixedClock,
  sequenceIds
} from './index.js';
import type {
  ActivityContext,
  ActivityProvider,
  ActivityTransition,
  JsonValue,
  LifeOsModule,
  PlanCandidate
} from './index.js';

function testProvider(): ActivityProvider {
  return {
    type: 'probe',
    version: '1',
    async start(): Promise<ActivityTransition> {
      return { state: { count: 0 }, status: 'active' };
    },
    async dispatch(state, action): Promise<ActivityTransition> {
      const current = state as { count: number };
      if (action === 'finish') return { state: { count: current.count }, status: 'completed' };
      return { state: { count: current.count + 1 }, status: 'active' };
    }
  };
}

function testModule(candidates: PlanCandidate[] = []): LifeOsModule {
  return {
    manifest: { id: 'test', name: 'Test', version: '1' },
    activities: [testProvider()],
    async plan(context) {
      return [
        ...candidates,
        ...context.activeSessions
          .filter((session) => session.activityType === 'probe')
          .map(
            (session): PlanCandidate => ({
              id: `resume:${session.id}`,
              moduleId: 'test',
              title: 'Resume probe',
              reason: 'Existing work',
              kind: 'resume',
              effort: 1,
              minutes: 3,
              sessionId: session.id
            })
          )
      ];
    }
  };
}

function harness(candidates: PlanCandidate[] = []) {
  const clock = fixedClock('2026-01-01T00:00:00.000Z');
  const store = new MemoryDocumentStore();
  const ids = sequenceIds('test');
  const modules = new ModuleRegistry();
  modules.register(testModule(candidates));
  const sessions = new ActivitySessionService(modules, store, clock, ids);
  const planner = new NextStepPlanner(modules, sessions, clock);
  return { modules, sessions, planner, clock };
}

describe('low-energy planner', () => {
  it('filters candidates by energy effort without persisting a task list', async () => {
    const { planner, sessions } = harness([
      { id: 'tiny', moduleId: 'test', title: 'Tiny', reason: '', kind: 'lesson', effort: 1, minutes: 3 },
      { id: 'medium', moduleId: 'test', title: 'Medium', reason: '', kind: 'lesson', effort: 3, minutes: 8 },
      { id: 'large', moduleId: 'test', title: 'Large', reason: '', kind: 'lesson', effort: 5, minutes: 20 }
    ]);

    const low = await planner.plan({ energy: 'low' });
    expect(low.primary?.id).toBe('tiny');
    expect(low.alternatives.map((item) => item.id)).not.toContain('medium');

    const medium = await planner.plan({ energy: 'medium' });
    expect(medium.alternatives.map((item) => item.id)).toContain('medium');

    const high = await planner.plan({ energy: 'high' });
    expect(high.alternatives.map((item) => item.id)).toContain('large');
    expect(await sessions.listAll()).toHaveLength(0);
  });

  it('returns a rest message instead of inventing overdue work', async () => {
    const { planner } = harness([
      { id: 'hard', moduleId: 'test', title: 'Hard', reason: '', kind: 'other', effort: 4, minutes: 30 }
    ]);
    const result = await planner.plan({ energy: 'low' });
    expect(result.primary).toBeNull();
    expect(result.message).toContain('休息');
  });

  it('offers an interrupted session as the next step and resumes its exact state', async () => {
    const { planner, sessions } = harness();
    const started = await sessions.start({ moduleId: 'test', activityType: 'probe', input: null });
    const paused = await sessions.dispatch(started.id, 'increment');
    expect(paused.data).toEqual({ count: 1 });

    const plan = await planner.plan({ energy: 'low' });
    expect(plan.primary?.sessionId).toBe(started.id);
    expect(plan.primary?.kind).toBe('resume');

    const resumed = await sessions.resume(started.id);
    expect(resumed.data).toEqual({ count: 1 });
    await sessions.dispatch(started.id, 'increment');
    expect((await sessions.resume(started.id)).data).toEqual({ count: 2 });
  });

  it('discarding a session creates no debt or hidden resumable work', async () => {
    const { planner, sessions } = harness();
    const started = await sessions.start({ moduleId: 'test', activityType: 'probe', input: null });
    await sessions.dispatch(started.id, 'increment');
    await sessions.discard(started.id);

    expect(await sessions.listAll()).toHaveLength(0);
    expect((await planner.plan({ energy: 'low' })).primary).toBeNull();
    expect((await planner.plan({ energy: 'low' })).primary).toBeNull();
  });

  it('respects a short available-minutes window', async () => {
    const { planner } = harness([
      { id: 'ten', moduleId: 'test', title: 'Ten', reason: '', kind: 'lesson', effort: 1, minutes: 10 }
    ]);
    expect((await planner.plan({ energy: 'low', availableMinutes: 5 })).primary).toBeNull();
    expect((await planner.plan({ energy: 'low', availableMinutes: 10 })).primary?.id).toBe('ten');
  });
});

describe('activity session lifecycle', () => {
  it('completes and refuses further dispatch', async () => {
    const { sessions } = harness();
    const started = await sessions.start({ moduleId: 'test', activityType: 'probe', input: null });
    const finished = await sessions.dispatch(started.id, 'finish');
    expect(finished.status).toBe('completed');
    await expect(sessions.dispatch(started.id, 'increment')).rejects.toThrow('already completed');
  });

  it('rejects a missing session with a typed error', async () => {
    const { sessions } = harness();
    await expect(sessions.resume('missing')).rejects.toThrow('Session not found');
  });
});
