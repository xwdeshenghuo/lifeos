import { PartitionStore, type Clock, type DocumentStore } from '@lifeos/kernel';
import type { SpeakingCourse, SpeakingEpisode } from '@lifeos/learning';

export const SPEAKING_PROGRESS_PARTITION = 'module.indonesian.speaking';
export const SPEAKING_PROGRESS_PARTITION_VERSION = 1;

export interface SpeakingProgressRecord {
  episodeId: string;
  stepIndex: number;
  completed: boolean;
  lastHeardAt: string;
  contentVersion: string;
}

export interface NextSpeakingEpisode {
  episode: SpeakingEpisode;
  replay: boolean;
}

/**
 * Speaking is optional and unscored. Its progress is only a bookmark; it never
 * becomes evidence and never creates a daily obligation.
 */
export class SpeakingProgressService {
  private readonly store: PartitionStore<SpeakingProgressRecord>;

  constructor(store: DocumentStore, private readonly clock: Clock) {
    this.store = new PartitionStore<SpeakingProgressRecord>(
      store,
      SPEAKING_PROGRESS_PARTITION,
      SPEAKING_PROGRESS_PARTITION_VERSION,
      clock
    );
  }

  async get(episodeId: string): Promise<SpeakingProgressRecord | undefined> {
    return (await this.store.get(episodeId))?.data;
  }

  async list(): Promise<SpeakingProgressRecord[]> {
    return (await this.store.list()).map((record) => record.data);
  }

  async mark(
    episodeId: string,
    stepIndex: number,
    completed: boolean,
    contentVersion: string
  ): Promise<SpeakingProgressRecord> {
    const existing = await this.get(episodeId);
    if (existing?.completed && !completed && existing.contentVersion === contentVersion) {
      return existing;
    }
    const record: SpeakingProgressRecord = {
      episodeId,
      stepIndex,
      completed,
      lastHeardAt: this.clock.now(),
      contentVersion
    };
    await this.store.put(episodeId, record);
    return record;
  }

  async nextEpisode(
    course: SpeakingCourse,
    availableSourceIds?: ReadonlySet<string>
  ): Promise<NextSpeakingEpisode | null> {
    const records = await this.list();
    const completed = new Set(records.filter((record) => record.completed).map((record) => record.episodeId));
    const eligible = availableSourceIds
      ? course.episodes.filter((episode) =>
          episode.sourceEpisodeIds.every((sourceId) => availableSourceIds.has(sourceId))
        )
      : course.episodes;
    const next = eligible.find((episode) => !completed.has(episode.id));
    if (next) return { episode: next, replay: false };
    if (!course.episodes.every((episode) => completed.has(episode.id))) return null;
    const first = eligible[0];
    return first ? { episode: first, replay: true } : null;
  }
}
