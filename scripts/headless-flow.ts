import {
  ActivitySessionService,
  MemoryDocumentStore,
  ModuleRegistry,
  NextStepPlanner,
  mutableClock,
  sequenceIds,
  type ActivitySnapshot,
  type PlanResult
} from '@lifeos/kernel';
import { BundleService } from '@lifeos/data';
import { FsrsAdapter } from '@lifeos/srs-fsrs';
import {
  INDONESIAN_MODULE_ID,
  createIndonesianModule,
  type IndonesianModuleRuntime
} from '@lifeos/module-indonesian';

const START = '2026-01-01T00:00:00.000Z';
const FOUR_DAYS_LATER = '2026-01-05T00:00:00.000Z';

async function completeLesson(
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
        if (!task) throw new Error(`Task not found: ${view.step.id}`);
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

async function completeReview(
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
      if (!task) throw new Error(`Review task not found: ${view.current.task.id}`);
      snapshot = await sessions.dispatch(snapshot.id, {
        type: 'submit',
        response: { kind: 'text', value: task.answer[0] ?? '' }
      });
    } else if (view.phase === 'feedback') {
      snapshot = await sessions.dispatch(snapshot.id, { type: 'advance' });
    }
  }
  return snapshot;
}

function printPlan(label: string, plan: PlanResult): void {
  console.log(`\n[${label}]`);
  if (!plan.primary) {
    console.log(plan.message);
    return;
  }
  console.log(`主建议: ${plan.primary.title} (effort ${plan.primary.effort}, ${plan.primary.minutes} 分钟)`);
  console.log(`理由: ${plan.primary.reason}`);
  for (const alternative of plan.alternatives) {
    console.log(`可选: ${alternative.title} (effort ${alternative.effort})`);
  }
}

async function main(): Promise<void> {
  const clock = mutableClock(START);
  const store = new MemoryDocumentStore();
  const ids = sequenceIds('demo');
  const srs = await FsrsAdapter.create();
  const runtime = createIndonesianModule({ store, clock, ids, srs });
  const modules = new ModuleRegistry();
  modules.register(runtime.module);
  const sessions = new ActivitySessionService(modules, store, clock, ids);
  const planner = new NextStepPlanner(modules, sessions, clock);

  console.log('Life OS · 低精力个人生命操作系统');
  console.log('内核只知道模块、活动、记录和迁移；它不知道印尼语。');

  printPlan('第一天，低精力', await planner.plan({ energy: 'low' }));

  const lesson = await sessions.start({
    moduleId: INDONESIAN_MODULE_ID,
    activityType: 'lesson',
    input: { lessonId: 1 }
  });
  const finishedLesson = await completeLesson(sessions, runtime, lesson.id);
  console.log(`\n第 1 课完成: ${finishedLesson.status}`);
  console.log(`证据: ${(await runtime.evidence.list()).length} 条；记忆投影: ${(await runtime.memory.all()).length} 项`);

  const interrupted = await sessions.start({
    moduleId: INDONESIAN_MODULE_ID,
    activityType: 'lesson',
    input: { lessonId: 2 }
  });
  await sessions.dispatch(interrupted.id, { type: 'advance' });
  printPlan('第二天，只过了一小步', await planner.plan({ energy: 'low' }));
  await sessions.discard(interrupted.id);
  printPlan('离开后，不制造任务债', await planner.plan({ energy: 'low' }));

  clock.set(FOUR_DAYS_LATER);
  const duePlan = await planner.plan({ energy: 'low' });
  printPlan('四天后，出现到期复习', duePlan);
  if (duePlan.primary?.activityType === 'review') {
    const review = await sessions.start({
      moduleId: INDONESIAN_MODULE_ID,
      activityType: 'review',
      input: { limit: 5 }
    });
    const finishedReview = await completeReview(sessions, runtime, review.id);
    console.log(`\n到期复习完成: ${finishedReview.status}`);
    console.log(`复习证据: ${(await runtime.evidence.list()).filter((record) => record.source === 'review').length} 条`);
  }

  const bundle = await new BundleService(store, clock, modules, '0.2.0').exportBundle();
  console.log('\n开放数据导出 (lifeos.bundle)');
  for (const partition of bundle.partitions) {
    console.log(`- ${partition.id}: ${partition.records.length} 条记录，schema v${partition.schemaVersion}`);
  }
  console.log(`分区数: ${bundle.partitions.length}；格式版本: ${bundle.formatVersion}`);

  const restoredStore = new MemoryDocumentStore();
  const report = await new BundleService(restoredStore, clock, modules, '0.2.0').importBundle(bundle);
  const restored = createIndonesianModule({
    store: restoredStore,
    clock,
    ids: sequenceIds('restored'),
    srs: await FsrsAdapter.create()
  });
  console.log(`恢复后证据: ${(await restored.evidence.list()).length} 条；警告: ${report.warnings.length}`);
  console.log('\n无 UI、无网络也应该能跑通同一套内核。');
}

await main();
