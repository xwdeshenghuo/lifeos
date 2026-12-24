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
  ListeningActivityProvider,
  readListeningActivityData
} from './listening-activity.js';
import {
  INDONESIAN_LISTENING_COURSE,
  INDONESIAN_LISTENING_VERSION
} from './listening-content.js';
import {
  LISTENING_PROGRESS_PARTITION,
  LISTENING_PROGRESS_PARTITION_VERSION,
  ListeningProgressService
} from './listening-progress.js';
import {
  PROGRESS_PARTITION,
  PROGRESS_PARTITION_VERSION,
  ProgressService
} from './progress.js';
import {
  ReviewActivityProvider,
  readReviewActivityData
} from './review-activity.js';
import {
  SpeakingActivityProvider,
  readSpeakingActivityData
} from './speaking-activity.js';
import {
  INDONESIAN_SPEAKING_COURSE,
  INDONESIAN_SPEAKING_VERSION
} from './speaking-content.js';
import {
  SPEAKING_PROGRESS_PARTITION,
  SPEAKING_PROGRESS_PARTITION_VERSION,
  SpeakingProgressService
} from './speaking-progress.js';

export const INDONESIAN_MODULE_ID = 'indonesian';
export const INDONESIAN_MODULE_VERSION = '0.3.0';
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
  listeningCourse: typeof INDONESIAN_LISTENING_COURSE;
  listeningProvider: ListeningActivityProvider;
  listeningProgress: ListeningProgressService;
  speakingCourse: typeof INDONESIAN_SPEAKING_COURSE;
  speakingProvider: SpeakingActivityProvider;
  speakingProgress: SpeakingProgressService;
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
  const listeningCourse = INDONESIAN_LISTENING_COURSE;
  const listeningProgress = new ListeningProgressService(options.store, options.clock);
  const listeningProvider = new ListeningActivityProvider(
    listeningCourse,
    listeningProgress,
    INDONESIAN_LISTENING_VERSION
  );
  const speakingCourse = INDONESIAN_SPEAKING_COURSE;
  const speakingProgress = new SpeakingProgressService(options.store, options.clock);
  const speakingProvider = new SpeakingActivityProvider(
    speakingCourse,
    speakingProgress,
    INDONESIAN_SPEAKING_VERSION,
    listeningProgress
  );

  const plan = async (context: ModulePlanContext): Promise<PlanCandidate[]> => {
    const candidates: PlanCandidate[] = [];

    for (const session of context.activeSessions) {
      if (session.moduleId !== INDONESIAN_MODULE_ID) continue;

      if (session.activityType === 'listen') {
        const data = readListeningActivityData(session.data);
        if (!data || data.contentVersion !== INDONESIAN_LISTENING_VERSION) continue;
        const episode = listeningCourse.episodes.find((item) => item.id === data.episodeId);
        if (!episode) continue;
        candidates.push({
          id: `resume:${session.id}`,
          moduleId: INDONESIAN_MODULE_ID,
          title: `继续听：第 ${episode.number} 听 · ${episode.titleZh}`,
          reason: '上次停在这里。接着听就好，不用看，也不用回答。',
          kind: 'resume',
          effort: 1,
          minutes: 5,
          priority: 150,
          sessionId: session.id,
          activityType: 'listen',
          input: { episodeId: episode.id }
        });
      } else if (session.activityType === 'speak') {
        const data = readSpeakingActivityData(session.data);
        if (!data || data.contentVersion !== INDONESIAN_SPEAKING_VERSION) continue;
        const episode = speakingCourse.episodes.find((item) => item.id === data.episodeId);
        if (!episode) continue;
        candidates.push({
          id: `resume:${session.id}`,
          moduleId: INDONESIAN_MODULE_ID,
          title: `继续开口：第 ${episode.number} 组 · ${episode.titleZh}`,
          reason: '上次停在这里。接着开口就好，不评分，也不用答对。',
          kind: 'resume',
          effort: 1,
          minutes: 4,
          priority: 125,
          sessionId: session.id,
          activityType: 'speak',
          input: { episodeId: episode.id }
        });
      } else if (session.activityType === 'lesson') {
        const data = readLessonActivityData(session.data);
        if (!data || data.contentVersion !== contentVersion) continue;
        const lesson = catalog.getLesson(data.lessonId);
        candidates.push({
          id: `resume:${session.id}`,
          moduleId: INDONESIAN_MODULE_ID,
          title: `可选读写：继续 ${lesson.titleZh}`,
          reason: '这是可选的读写练习，需要看字和答题；不想做就忽略。',
          kind: 'resume',
          effort: 1,
          minutes: 5,
          priority: 60,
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
          title: '可选复习：继续',
          reason: '这是可选的词句复习，需要看字或答题；不做也没关系。',
          kind: 'resume',
          effort: 1,
          minutes: 5,
          priority: 55,
          sessionId: session.id,
          activityType: 'review',
          input: { limit: 5 }
        });
      }
    }

    const nextListening = await listeningProgress.nextEpisode(listeningCourse);
    if (nextListening) {
      const episode = nextListening.episode;
      candidates.push({
        id: `listen:${episode.id}`,
        moduleId: INDONESIAN_MODULE_ID,
        title: `${nextListening.replay ? '再听' : '听'}：第 ${episode.number} 听 · ${episode.titleZh}`,
        reason: nextListening.optional
          ? '这是应急备用听。只在需要时听，也可以不听。'
          : nextListening.replay
            ? '已经听过一轮。想再听就听，不想听就休息。'
            : '不用看，不用回答。戴耳机，躺着听一小段。',
        kind: 'listen',
        effort: 1,
        minutes: 6,
        priority: 130,
        activityType: 'listen',
        input: { episodeId: episode.id }
      });
    }

    const completedListening = new Set(
      (await listeningProgress.list())
        .filter((record) => record.completed)
        .map((record) => record.episodeId)
    );
    if (completedListening.size >= 2) {
      const nextSpeaking = await speakingProgress.nextEpisode(speakingCourse, completedListening);
      if (nextSpeaking) {
        const episode = nextSpeaking.episode;
        candidates.push({
          id: `speak:${episode.id}`,
          moduleId: INDONESIAN_MODULE_ID,
          title: `${nextSpeaking.replay ? '再开口' : '可选开口'}：第 ${episode.number} 组 · ${episode.titleZh}`,
          reason: nextSpeaking.replay
            ? '已经跟读过一轮。想开口时再说，不评分，也不要求答对。'
            : '听了几集后，想开口时再跟读。没有麦克风、评分或必答。',
          kind: 'speak',
          effort: 1,
          minutes: 4,
          priority: 70,
          activityType: 'speak',
          input: { episodeId: episode.id }
        });
      }
    }

    const reviewRefs = await reviewProvider.preview(context.now, 5);
    if (reviewRefs.length > 0) {
      candidates.push({
        id: 'review:due',
        moduleId: INDONESIAN_MODULE_ID,
        title: `可选复习：${reviewRefs.length} 个到期词句`,
        reason: '需要看字或答题；不做也没关系，不会产生欠账。',
        kind: 'review',
        effort: 1,
        minutes: 5,
        priority: 50,
        activityType: 'review',
        input: { limit: 5 }
      });
    }

    const next = await progress.nextLesson(catalog);
    if (next) {
      candidates.push({
        id: `lesson:${next.id}`,
        moduleId: INDONESIAN_MODULE_ID,
        title: `可选读写：第 ${next.id} 课 · ${next.titleZh}`,
        reason: '这是可选的识字/读写练习，需要看字和答题；零基础默认不用做。',
        kind: 'lesson',
        effort: 2,
        minutes: 5,
        priority: 10,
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
      description: '先听见，再开口；读写是独立可选的练习。',
      partitions: [
        { id: MEMORY_PARTITION, owner: INDONESIAN_MODULE_ID, schemaVersion: MEMORY_PARTITION_VERSION },
        { id: EVIDENCE_PARTITION, owner: EVIDENCE_PARTITION_OWNER, schemaVersion: EVIDENCE_PARTITION_VERSION },
        { id: PROGRESS_PARTITION, owner: INDONESIAN_MODULE_ID, schemaVersion: PROGRESS_PARTITION_VERSION },
        { id: LISTENING_PROGRESS_PARTITION, owner: INDONESIAN_MODULE_ID, schemaVersion: LISTENING_PROGRESS_PARTITION_VERSION },
        { id: SPEAKING_PROGRESS_PARTITION, owner: INDONESIAN_MODULE_ID, schemaVersion: SPEAKING_PROGRESS_PARTITION_VERSION }
      ]
    },
    activities: [lessonProvider, reviewProvider, listeningProvider, speakingProvider],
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
    reviewProvider,
    listeningCourse,
    listeningProvider,
    listeningProgress,
    speakingCourse,
    speakingProvider,
    speakingProgress
  };
}
