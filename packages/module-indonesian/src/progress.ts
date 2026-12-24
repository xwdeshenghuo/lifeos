import { PartitionStore, type Clock, type DocumentStore } from '@lifeos/kernel';
import type { CourseCatalog } from '@lifeos/learning';

export const PROGRESS_PARTITION = 'module.indonesian.progress';
export const PROGRESS_PARTITION_VERSION = 1;

export interface LessonProgressRecord {
  lessonId: number;
  status: 'completed';
  completedAt: string;
  contentVersion: string;
}

export class ProgressService {
  private readonly store: PartitionStore<LessonProgressRecord>;

  constructor(store: DocumentStore, private readonly clock: Clock) {
    this.store = new PartitionStore<LessonProgressRecord>(store, PROGRESS_PARTITION, PROGRESS_PARTITION_VERSION, clock);
  }

  async markCompleted(lessonId: number, contentVersion: string): Promise<LessonProgressRecord> {
    const existing = await this.get(lessonId);
    if (existing) return existing;
    const record: LessonProgressRecord = {
      lessonId,
      status: 'completed',
      completedAt: this.clock.now(),
      contentVersion
    };
    await this.store.put(String(lessonId), record);
    return record;
  }

  async get(lessonId: number): Promise<LessonProgressRecord | undefined> {
    return (await this.store.get(String(lessonId)))?.data;
  }

  async list(): Promise<LessonProgressRecord[]> {
    return (await this.store.list())
      .map((record) => record.data)
      .sort((a, b) => a.lessonId - b.lessonId);
  }

  async completedLessonIds(): Promise<Set<number>> {
    return new Set((await this.list()).map((record) => record.lessonId));
  }

  async nextLesson(catalog: CourseCatalog): Promise<CourseCatalog['pack']['lessons'][number] | undefined> {
    const completed = await this.completedLessonIds();
    return catalog.pack.lessons
      .slice()
      .sort((a, b) => a.id - b.id)
      .find((lesson) => !completed.has(lesson.id));
  }
}
