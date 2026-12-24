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

async function finishListening(
  sessions: ActivitySessionService,
  runtime: IndonesianModuleRuntime,
  sessionId: string
): Promise<ActivitySnapshot> {
  let snapshot = await sessions.resume(sessionId);
  for (let guard = 0; guard < 500 && snapshot.status === 'active'; guard += 1) {
    const view = runtime.listeningProvider.view(snapshot.data);
    if (view.completed) break;
    snapshot = await sessions.dispatch(snapshot.id, { type: 'advance' });
  }
  return snapshot;
}

async function finishSpeaking(
  sessions: ActivitySessionService,
  runtime: IndonesianModuleRuntime,
  sessionId: string
): Promise<ActivitySnapshot> {
  let snapshot = await sessions.resume(sessionId);
  for (let guard = 0; guard < 100 && snapshot.status === 'active'; guard += 1) {
    const view = runtime.speakingProvider.view(snapshot.data);
    if (view.completed) break;
    snapshot = await sessions.dispatch(snapshot.id, { type: 'advance' });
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
  it('offers listening first on a low-energy day and completes it without tasks', async () => {
    const h = await harness();
    const plan = await h.planner.plan({ energy: 'low' });
    expect(plan.primary?.activityType).toBe('listen');
    expect(plan.primary?.input).toEqual({ episodeId: 'listen-01' });
    expect(plan.alternatives.map((candidate) => candidate.activityType)).toContain('lesson');

    const started = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'listen',
      input: { episodeId: 'listen-01' }
    });
    const finished = await finishListening(h.sessions, h.runtime, started.id);
    expect(finished.status).toBe('completed');
    expect(await h.runtime.listeningProgress.get('listen-01')).toMatchObject({ completed: true });
    expect((await h.runtime.evidence.list()).length).toBe(0);
    expect((await h.runtime.memory.all()).length).toBe(0);

    const next = await h.planner.plan({ energy: 'low' });
    expect(next.primary?.activityType).toBe('listen');
    expect(next.primary?.input).toEqual({ episodeId: 'listen-02' });
  });

  it('resumes an interrupted listening session and discarding it creates no hidden work', async () => {
    const h = await harness();
    const started = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'listen',
      input: { episodeId: 'listen-01' }
    });
    await h.sessions.dispatch(started.id, { type: 'advance' });

    const interrupted = await h.planner.plan({ energy: 'low' });
    expect(interrupted.primary?.sessionId).toBe(started.id);
    expect(interrupted.primary?.kind).toBe('resume');

    await h.sessions.discard(started.id);
    const afterDiscard = await h.planner.plan({ energy: 'low' });
    expect(afterDiscard.primary?.sessionId).toBeUndefined();
    expect(afterDiscard.primary?.id).toBe('listen:listen-01');
  });

  it('keeps lessons and reviews as optional alternatives while listening stays primary', async () => {
    const h = await harness();
    const lesson = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'lesson',
      input: { lessonId: 1 }
    });
    const finishedLesson = await finishLesson(h.sessions, h.runtime, lesson.id);
    expect(finishedLesson.status).toBe('completed');
    expect(await h.runtime.progress.get(1)).toBeDefined();
    expect((await h.runtime.evidence.list()).length).toBe(10);
    expect((await h.runtime.memory.all()).length).toBeGreaterThan(0);

    h.clock.set(LATER);
    const dueBefore = await h.runtime.memory.dueCount();
    expect(dueBefore).toBeGreaterThan(0);

    const plan = await h.planner.plan({ energy: 'low' });
    expect(plan.primary?.activityType).toBe('listen');
    const alternatives = plan.alternatives.map((candidate) => candidate.activityType);
    expect(alternatives).toContain('review');
    expect(alternatives).toContain('lesson');

    const review = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'review',
      input: { limit: 5 }
    });
    const activePlan = await h.planner.plan({ energy: 'low' });
    const activeReview = activePlan.alternatives.find((candidate) => candidate.sessionId === review.id);
    expect(activeReview?.kind).toBe('resume');
    expect(activeReview?.activityType).toBe('review');

    const finishedReview = await finishReview(h.sessions, h.runtime, review.id);
    expect(finishedReview.status).toBe('completed');
    expect(await h.runtime.memory.dueCount()).toBeLessThanOrEqual(dueBefore);
    const reviewEvidence = (await h.runtime.evidence.list()).filter((record) => record.source === 'review');
    expect(reviewEvidence.length).toBeGreaterThan(0);
  });

  it('replaying a finished episode never turns completion back into unfinished work', async () => {
    const h = await harness();
    const first = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'listen',
      input: { episodeId: 'listen-01' }
    });
    await finishListening(h.sessions, h.runtime, first.id);

    const replay = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'listen',
      input: { episodeId: 'listen-01' }
    });
    await h.sessions.dispatch(replay.id, { type: 'advance' });
    expect(await h.runtime.listeningProgress.get('listen-01')).toMatchObject({ completed: true });
    await h.sessions.discard(replay.id);
    const plan = await h.planner.plan({ energy: 'low' });
    expect(plan.primary?.input).toEqual({ episodeId: 'listen-02' });
  });

  it('walks all listening episodes including the optional emergency episode, then offers a replay', async () => {
    const h = await harness();
    for (const episode of h.runtime.listeningCourse.episodes) {
      const started = await h.sessions.start({
        moduleId: INDONESIAN_MODULE_ID,
        activityType: 'listen',
        input: { episodeId: episode.id }
      });
      const finished = await finishListening(h.sessions, h.runtime, started.id);
      expect(finished.status, `listening ${episode.id}`).toBe('completed');
    }
    expect((await h.runtime.listeningProgress.list()).filter((record) => record.completed)).toHaveLength(11);
    const replay = await h.planner.plan({ energy: 'low' });
    expect(replay.primary?.activityType).toBe('listen');
    expect(replay.primary?.input).toEqual({ episodeId: 'listen-01' });
    expect(replay.primary?.reason).toContain('已经听过一轮');
  });

  it('the optional literacy path still completes all ten authored lessons', async () => {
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
    const plan = await h.planner.plan({ energy: 'low' });
    expect(plan.primary?.activityType).toBe('listen');
  });

  it('offers optional speaking only after two listening episodes, without tasks or evidence', async () => {
    const h = await harness();
    const before = await h.planner.plan({ energy: 'low' });
    expect(before.alternatives.map((candidate) => candidate.activityType)).not.toContain('speak');

    for (const episodeId of ['listen-01', 'listen-02']) {
      const started = await h.sessions.start({
        moduleId: INDONESIAN_MODULE_ID,
        activityType: 'listen',
        input: { episodeId }
      });
      await finishListening(h.sessions, h.runtime, started.id);
    }

    const plan = await h.planner.plan({ energy: 'low' });
    expect(plan.primary?.activityType).toBe('listen');
    const speaking = plan.alternatives.find((candidate) => candidate.activityType === 'speak');
    expect(speaking?.kind).toBe('speak');
    expect(speaking?.input).toEqual({ episodeId: 'speak-01' });

    const started = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'speak',
      input: { episodeId: 'speak-01' }
    });
    const interrupted = await h.planner.plan({ energy: 'low' });
    const resume = interrupted.alternatives.find((candidate) => candidate.sessionId === started.id);
    expect(resume?.activityType).toBe('speak');
    expect(resume?.kind).toBe('resume');

    const finished = await finishSpeaking(h.sessions, h.runtime, started.id);
    expect(finished.status).toBe('completed');
    expect(await h.runtime.speakingProgress.get('speak-01')).toMatchObject({ completed: true });
    expect((await h.runtime.evidence.list()).length).toBe(0);
    expect((await h.runtime.memory.all()).length).toBe(0);

    // The next group only appears once the listening episodes it reuses are heard.
    expect(
      await h.runtime.speakingProgress.nextEpisode(
        h.runtime.speakingCourse,
        new Set(['listen-01', 'listen-02'])
      )
    ).toBeNull();
    expect(
      (await h.runtime.speakingProgress.nextEpisode(
        h.runtime.speakingCourse,
        new Set(['listen-01', 'listen-02', 'listen-05', 'listen-06', 'listen-07'])
      ))?.episode.id
    ).toBe('speak-02');
  });

  it('keeps a completed speaking group complete when replayed', async () => {
    const h = await harness();
    const first = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'speak',
      input: { episodeId: 'speak-01' }
    });
    await finishSpeaking(h.sessions, h.runtime, first.id);
    const replay = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'speak',
      input: { episodeId: 'speak-01' }
    });
    await h.sessions.dispatch(replay.id, { type: 'advance' });
    expect(await h.runtime.speakingProgress.get('speak-01')).toMatchObject({ completed: true });
    await h.sessions.discard(replay.id);
    const next = await h.runtime.speakingProgress.nextEpisode(h.runtime.speakingCourse);
    expect(next?.episode.id).toBe('speak-02');
  });

  it('exports and restores personal data through the open bundle boundary', async () => {
    const h = await harness();
    const lesson = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'lesson',
      input: { lessonId: 1 }
    });
    await finishLesson(h.sessions, h.runtime, lesson.id);
    const listening = await h.sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'listen',
      input: { episodeId: 'listen-01' }
    });
    await finishListening(h.sessions, h.runtime, listening.id);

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
    expect(await target.listeningProgress.get('listen-01')).toMatchObject({ completed: true });
    expect((await target.evidence.list()).length).toBe(sourceEvidence.length);
    expect((await target.memory.all()).length).toBe(sourceMemory.length);
  });
});
