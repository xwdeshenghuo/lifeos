import { describe, expect, it } from 'vitest';
import {
  ActivitySessionService,
  MemoryDocumentStore,
  ModuleRegistry,
  NextStepPlanner,
  mutableClock,
  sequenceIds,
  type ActivitySnapshot
} from '@lifeos/kernel';
import { BundleService } from '@lifeos/data';
import { FsrsAdapter } from '@lifeos/srs-fsrs';
import {
  INDONESIAN_MODULE_ID,
  createIndonesianModule,
  type IndonesianModuleRuntime
} from './module.js';

const START = '2026-01-01T00:00:00.000Z';
const LATER = '2026-01-05T00:00:00.000Z';

async function harness() {
  const clock = mutableClock(START);
  const store = new MemoryDocumentStore();
  const ids = sequenceIds('test');
  const srs = await FsrsAdapter.create();
  const runtime = createIndonesianModule({ store, clock, ids, srs });
  const modules = new ModuleRegistry();
  modules.register(runtime.module);
  const sessions = new ActivitySessionService(modules, store, clock, ids);
  const planner = new NextStepPlanner(modules, sessions, clock);
  return { clock, store, ids, srs, runtime, modules, sessions, planner };
}

async function finishLesson(
  sessions: ActivitySessionService,
  runtime: IndonesianModuleRuntime,
  sessionId: string
): Promise<ActivitySnapshot> {
  let snapshot = await sessions.resume(sessionId);
  for (let guard = 0; guard < 400 && snapshot.status === 'active'; guard += 1) {
    const view = runtime.lessonProvider.view(snapshot.data);
    if (view.completed) break;
    if (view.phase === 'open') {
      if (view.step?.kind === 'task') {
        const task = runtime.catalog.getTask(view.step.id)?.task;
        if (!task) throw new Error(`No task for step ${view.step.id}`);
        snapshot = await sessions.dispatch(snapshot.id, {
          type: 'submit',
          response: { kind: 'text', value: task.answer[0] ?? '' }
        });
      } else {
        snapshot = await sessions.dispatch(snapshot.id, { type: 'advance' });
      }
    } else if (view.phase === 'feedback') {
      snapshot = await sessions.dispatch(snapshot.id, { type: 'advance' });
    }
  }
  return snapshot;
}

async function finishReview(
  sessions: ActivitySessionService,
  runtime: IndonesianModuleRuntime,
  sessionId: string
): Promise<ActivitySnapshot> {
  let snapshot = await sessions.resume(sessionId);
  for (let guard = 0; guard < 100 && snapshot.status === 'active'; guard += 1) {
    const view = runtime.reviewProvider.view(snapshot.data);
    if (view.completed) break;
    if (view.phase === 'open' && view.current) {
      const task = runtime.catalog.getTask(view.current.task.id)?.task;
      if (!task) throw new Error(`No review task for ${view.current.task.id}`);
      snapshot = await sessions.dispatch(snapshot.id, {
        type: 'submit',
        response: { kind: 'text', value: task.answer[0] ?? '' }
      });
    } else if (view.phase === 'feedback') {
      snapshot = await sessions.dispatch(snapshot.id, { type: 'advance' });
    } else {
      break;
    }
  }
  return snapshot;
}

describe('Indonesian learning module', () => {
  it('offers the first lesson on a low-energy day and completes it with real evidence', async () => {
    const h = await harness();
    const plan = await h.planner.plan({ energy: 'low' });
    expect(plan.primary?.activityType).toBe('lesson');
    expect(plan.primary?.input).toEqual({ lessonId: 1 });

    const started = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'lesson',
      input: { lessonId: 1 }
    });
    const finished = await finishLesson(h.sessions, h.runtime, started.id);
    expect(finished.status).toBe('completed');
    expect(await h.runtime.progress.get(1)).toBeDefined();
    expect((await h.runtime.evidence.list()).length).toBe(10);
    expect((await h.runtime.memory.all()).length).toBeGreaterThan(0);

    const next = await h.planner.plan({ energy: 'low' });
    expect(next.primary?.id).toBe('lesson:2');
  });

  it('resumes an interrupted lesson and discarding it creates no hidden work', async () => {
    const h = await harness();
    const started = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'lesson',
      input: { lessonId: 1 }
    });
    await h.sessions.dispatch(started.id, { type: 'advance' });

    const interrupted = await h.planner.plan({ energy: 'low' });
    expect(interrupted.primary?.sessionId).toBe(started.id);
    expect(interrupted.primary?.kind).toBe('resume');

    await h.sessions.discard(started.id);
    const afterDiscard = await h.planner.plan({ energy: 'low' });
    expect(afterDiscard.primary?.sessionId).toBeUndefined();
    expect(afterDiscard.primary?.id).toBe('lesson:1');
  });

  it('offers a due review, resumes an active review session, and records review evidence', async () => {
    const h = await harness();
    const lesson = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'lesson',
      input: { lessonId: 1 }
    });
    await finishLesson(h.sessions, h.runtime, lesson.id);

    h.clock.set(LATER);
    const dueBefore = await h.runtime.memory.dueCount();
    expect(dueBefore).toBeGreaterThan(0);

    const plan = await h.planner.plan({ energy: 'low' });
    expect(plan.primary?.activityType).toBe('review');
    expect(plan.primary?.kind).toBe('review');

    const review = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'review',
      input: { limit: 5 }
    });
    const activePlan = await h.planner.plan({ energy: 'low' });
    expect(activePlan.primary?.sessionId).toBe(review.id);
    expect(activePlan.primary?.kind).toBe('resume');

    const finished = await finishReview(h.sessions, h.runtime, review.id);
    expect(finished.status).toBe('completed');
    expect(await h.runtime.memory.dueCount()).toBeLessThanOrEqual(dueBefore);
    const reviewEvidence = (await h.runtime.evidence.list()).filter((record) => record.source === 'review');
    expect(reviewEvidence.length).toBeGreaterThan(0);
  });

  it('completes all ten authored lessons and ends with a rest suggestion', async () => {
    const h = await harness();
    for (const lesson of h.runtime.catalog.listLessons()) {
      const started = await h.sessions.start({
        moduleId: INDONESIAN_MODULE_ID,
        activityType: 'lesson',
        input: { lessonId: lesson.id }
      });
      const finished = await finishLesson(h.sessions, h.runtime, started.id);
      expect(finished.status, `lesson ${lesson.id}`).toBe('completed');
    }
    expect((await h.runtime.progress.list()).map((record) => record.lessonId)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(await h.runtime.progress.nextLesson(h.runtime.catalog)).toBeUndefined();
    const rest = await h.planner.plan({ energy: 'low' });
    expect(rest.primary).toBeNull();
    expect(rest.message).toContain('休息');
  });

  it('exports and restores personal data through the open bundle boundary', async () => {
    const h = await harness();
    const lesson = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'lesson',
      input: { lessonId: 1 }
    });
    await finishLesson(h.sessions, h.runtime, lesson.id);

    const sourceEvidence = await h.runtime.evidence.list();
    const sourceMemory = await h.runtime.memory.all();
    const bundle = await new BundleService(h.store, h.clock, h.modules, '0.2.0').exportBundle();
    const targetStore = new MemoryDocumentStore();
    const report = await new BundleService(targetStore, h.clock, h.modules, '0.2.0').importBundle(bundle);
    const target = createIndonesianModule({
      store: targetStore,
      clock: h.clock,
      ids: sequenceIds('target'),
      srs: await FsrsAdapter.create()
    });

    expect(report.warnings).toEqual([]);
    expect(await target.progress.get(1)).toBeDefined();
    expect((await target.evidence.list()).length).toBe(sourceEvidence.length);
    expect((await target.memory.all()).length).toBe(sourceMemory.length);
  });
});
