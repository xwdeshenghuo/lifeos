import {
  PartitionStore,
  type Clock,
  type DocumentStore,
  type IdFactory,
  type LifeOsModule,
  type ModulePlanContext,
  type PlanCandidate
} from '@lifeos/kernel';
import {
  AdaptiveEngine,
  CourseCatalog,
  MemoryReviewService
} from '@lifeos/learning';
import type {
  CoursePack,
  LanguageEngine,
  MemoryRecord,
  SrsAlgorithm
} from '@lifeos/learning';
import { indonesianLanguage } from '@lifeos/language-id';
import { INDONESIAN_COURSE_PACK } from './content.js';
import {
  EVIDENCE_PARTITION,
  EVIDENCE_PARTITION_OWNER,
  EVIDENCE_PARTITION_VERSION,
  EvidenceRecorder
} from './evidence-store.js';
import {
  LessonActivityProvider,
  readLessonActivityData
} from './lesson-activity.js';
import {
  PROGRESS_PARTITION,
  PROGRESS_PARTITION_VERSION,
  ProgressService
} from './progress.js';
import {
  ReviewActivityProvider,
  readReviewActivityData
} from './review-activity.js';

export const INDONESIAN_MODULE_ID = 'indonesian';
export const INDONESIAN_MODULE_VERSION = '0.1.0';
export const MEMORY_PARTITION = 'module.indonesian.memory';
export const MEMORY_PARTITION_VERSION = 1;

export interface CreateIndonesianModuleOptions {
  store: DocumentStore;
  clock: Clock;
  ids: IdFactory;
  srs: SrsAlgorithm;
  language?: LanguageEngine;
  pack?: CoursePack;
  contentVersion?: string;
}

export interface IndonesianModuleRuntime {
  module: LifeOsModule;
  catalog: CourseCatalog;
  language: LanguageEngine;
  evidence: EvidenceRecorder;
  memory: MemoryReviewService;
  adaptive: AdaptiveEngine;
  progress: ProgressService;
  lessonProvider: LessonActivityProvider;
  reviewProvider: ReviewActivityProvider;
}

/**
 * The first Life OS learning module. It contributes content, planning candidates,
 * resumable activities and data partitions; the kernel knows none of those details.
 */
export function createIndonesianModule(options: CreateIndonesianModuleOptions): IndonesianModuleRuntime {
  const pack = options.pack ?? INDONESIAN_COURSE_PACK;
  const language = options.language ?? indonesianLanguage;
  const contentVersion = options.contentVersion ?? pack.version;
  const catalog = new CourseCatalog(pack);

  const evidence = new EvidenceRecorder(options.store, options.clock, options.ids);
  const memory = new MemoryReviewService(
    options.srs,
    new PartitionStore<MemoryRecord>(options.store, MEMORY_PARTITION, MEMORY_PARTITION_VERSION, options.clock),
    options.clock
  );
  const adaptive = new AdaptiveEngine(catalog);
  const progress = new ProgressService(options.store, options.clock);
  const lessonProvider = new LessonActivityProvider(
    catalog,
    language,
    options.clock,
    contentVersion,
    evidence,
    memory,
    progress
  );
  const reviewProvider = new ReviewActivityProvider(
    catalog,
    language,
    options.clock,
    adaptive,
    evidence,
    memory
  );

  const plan = async (context: ModulePlanContext): Promise<PlanCandidate[]> => {
    const candidates: PlanCandidate[] = [];

    for (const session of context.activeSessions) {
      if (session.moduleId !== INDONESIAN_MODULE_ID) continue;

      if (session.activityType === 'lesson') {
        const data = readLessonActivityData(session.data);
        if (!data || data.contentVersion !== contentVersion) continue;
        const lesson = catalog.getLesson(data.lessonId);
        candidates.push({
          id: `resume:${session.id}`,
          moduleId: INDONESIAN_MODULE_ID,
          title: `继续：${lesson.titleZh}`,
          reason: '上次停在这里。接着做一小步就好，剩下的以后再说。',
          kind: 'resume',
          effort: 1,
          minutes: 5,
          priority: 100,
          sessionId: session.id,
          activityType: 'lesson',
          input: { lessonId: lesson.id }
        });
      } else if (session.activityType === 'review') {
        const data = readReviewActivityData(session.data);
        if (!data) continue;
        candidates.push({
          id: `resume:${session.id}`,
          moduleId: INDONESIAN_MODULE_ID,
          title: '继续复习',
          reason: '上次的复习还没走完，随时可以停。',
          kind: 'resume',
          effort: 1,
          minutes: 5,
          priority: 110,
          sessionId: session.id,
          activityType: 'review',
          input: { limit: 5 }
        });
      }
    }

    const reviewRefs = await reviewProvider.preview(context.now, 5);
    if (reviewRefs.length > 0) {
      candidates.push({
        id: 'review:due',
        moduleId: INDONESIAN_MODULE_ID,
        title: `复习 ${reviewRefs.length} 个到期内容`,
        reason: '只是回忆，不计连续天数；可以随时停。',
        kind: 'review',
        effort: 1,
        minutes: 5,
        priority: 80,
        activityType: 'review',
        input: { limit: 5 }
      });
    }

    const next = await progress.nextLesson(catalog);
    if (next) {
      candidates.push({
        id: `lesson:${next.id}`,
        moduleId: INDONESIAN_MODULE_ID,
        title: `第 ${next.id} 课：${next.titleZh}`,
        reason: '开始一小段就好；进度会保留，可以随时离开。',
        kind: 'lesson',
        effort: 2,
        minutes: 5,
        priority: 20,
        activityType: 'lesson',
        input: { lessonId: next.id }
      });
    }

    return candidates;
  };

  const module: LifeOsModule = {
    manifest: {
      id: INDONESIAN_MODULE_ID,
      name: '印尼语',
      version: INDONESIAN_MODULE_VERSION,
      description: '不是背词表，而是能在印尼街道和柜台前开口的现行场景课。',
      partitions: [
        { id: MEMORY_PARTITION, owner: INDONESIAN_MODULE_ID, schemaVersion: MEMORY_PARTITION_VERSION },
        { id: EVIDENCE_PARTITION, owner: EVIDENCE_PARTITION_OWNER, schemaVersion: EVIDENCE_PARTITION_VERSION },
        { id: PROGRESS_PARTITION, owner: INDONESIAN_MODULE_ID, schemaVersion: PROGRESS_PARTITION_VERSION }
      ]
    },
    activities: [lessonProvider, reviewProvider],
    plan
  };

  return {
    module,
    catalog,
    language,
    evidence,
    memory,
    adaptive,
    progress,
    lessonProvider,
    reviewProvider
  };
}
