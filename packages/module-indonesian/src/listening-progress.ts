import { PartitionStore, type Clock, type DocumentStore } from '@lifeos/kernel';
import type { ListeningCourse, ListeningEpisode } from '@lifeos/learning';

export const LISTENING_PROGRESS_PARTITION = 'module.indonesian.listening';
export const LISTENING_PROGRESS_PARTITION_VERSION = 1;

export interface ListeningProgressRecord {
  episodeId: string;
  cueIndex: number;
  completed: boolean;
  lastHeardAt: string;
  contentVersion: string;
}

export interface NextListeningEpisode {
  episode: ListeningEpisode;
  replay: boolean;
  optional: boolean;
}

/**
 * Listening progress is just a bookmark. It never turns a missed day into a
 * debt, and a completed episode does not block a replay.
 */
export class ListeningProgressService {
  private readonly store: PartitionStore<ListeningProgressRecord>;

  constructor(store: DocumentStore, private readonly clock: Clock) {
    this.store = new PartitionStore<ListeningProgressRecord>(
      store,
      LISTENING_PROGRESS_PARTITION,
      LISTENING_PROGRESS_PARTITION_VERSION,
      clock
    );
  }

  async get(episodeId: string): Promise<ListeningProgressRecord | undefined> {
    return (await this.store.get(episodeId))?.data;
  }

  async list(): Promise<ListeningProgressRecord[]> {
    return (await this.store.list()).map((record) => record.data);
  }

  async mark(
    episodeId: string,
    cueIndex: number,
    completed: boolean,
    contentVersion: string
  ): Promise<ListeningProgressRecord> {
    const existing = await this.get(episodeId);
    // Replaying a finished episode must not turn it back into unfinished work.
    // The active session still carries the replay position.
    if (existing?.completed && !completed && existing.contentVersion === contentVersion) {
      return existing;
    }
    const record: ListeningProgressRecord = {
      episodeId,
      cueIndex,
      completed,
      lastHeardAt: this.clock.now(),
      contentVersion
    };
    await this.store.put(episodeId, record);
    return record;
  }

  async nextEpisode(course: ListeningCourse): Promise<NextListeningEpisode | null> {
    const records = await this.list();
    const completed = new Set(records.filter((record) => record.completed).map((record) => record.episodeId));
    const core = course.episodes.filter((episode) => !episode.optional);
    const optional = course.episodes.filter((episode) => episode.optional);
    const nextCore = core.find((episode) => !completed.has(episode.id));
    if (nextCore) return { episode: nextCore, replay: false, optional: false };
    const nextOptional = optional.find((episode) => !completed.has(episode.id));
    if (nextOptional) return { episode: nextOptional, replay: false, optional: true };
    const first = course.episodes[0];
    return first ? { episode: first, replay: true, optional: Boolean(first.optional) } : null;
  }
}
