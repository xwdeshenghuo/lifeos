import type { ActivityProvider, ActivityTransition, JsonValue } from '@lifeos/kernel';
import {
  flattenListeningCues,
  type ListeningCourse,
  type ListeningEpisode,
  type ListeningView
} from '@lifeos/learning';
import type { ListeningProgressService } from './listening-progress.js';

export interface ListeningActivityData {
  schemaVersion: 1;
  episodeId: string;
  contentVersion: string;
  cueIndex: number;
  startedAt: string;
  updatedAt: string;
  completed: boolean;
}

export class ListeningContentChangedError extends Error {
  constructor(public readonly savedVersion: string, public readonly currentVersion: string) {
    super(`Listening content changed (${savedVersion} -> ${currentVersion}); start a new session`);
    this.name = 'ListeningContentChangedError';
  }
}

export class InvalidListeningActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidListeningActionError';
  }
}

type ListeningAction = { type: 'advance' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseEpisodeId(input: JsonValue | undefined): string | undefined {
  if (input === null || input === undefined) return undefined;
  if (!isRecord(input)) throw new InvalidListeningActionError('Listening start input must be an object');
  if (input.episodeId === undefined) return undefined;
  if (typeof input.episodeId !== 'string' || input.episodeId.length === 0) {
    throw new InvalidListeningActionError('episodeId must be a non-empty string');
  }
  return input.episodeId;
}

function parseAction(action: JsonValue): ListeningAction {
  if (!isRecord(action) || typeof action.type !== 'string') {
    throw new InvalidListeningActionError('Listening action requires a type');
  }
  if (action.type === 'advance') return { type: 'advance' };
  throw new InvalidListeningActionError(`Unknown listening action: ${action.type}`);
}

function parseData(state: JsonValue): ListeningActivityData {
  if (!isRecord(state) || state.schemaVersion !== 1) {
    throw new InvalidListeningActionError('Unsupported listening session state');
  }
  if (
    typeof state.episodeId !== 'string' ||
    typeof state.contentVersion !== 'string' ||
    typeof state.cueIndex !== 'number' ||
    !Number.isInteger(state.cueIndex) ||
    state.cueIndex < 0 ||
    typeof state.startedAt !== 'string' ||
    typeof state.updatedAt !== 'string' ||
    typeof state.completed !== 'boolean'
  ) {
    throw new InvalidListeningActionError('Malformed listening session state');
  }
  return state as unknown as ListeningActivityData;
}

/**
 * Audio-first activity. It has no submit action, no score and no gate; the
 * learner only advances the listening position. All visual/audio playback
 * lives in an adapter, not here.
 */
export class ListeningActivityProvider implements ActivityProvider {
  readonly type = 'listen';
  readonly version = '1';

  constructor(
    private readonly course: ListeningCourse,
    private readonly progress: ListeningProgressService,
    private readonly contentVersion: string
  ) {}

  async start(input: JsonValue | undefined, context: { now: string }): Promise<ActivityTransition> {
    const requested = parseEpisodeId(input);
    let episode: ListeningEpisode | undefined;
    if (requested) {
      episode = this.course.episodes.find((item) => item.id === requested);
    } else {
      const next = await this.progress.nextEpisode(this.course);
      episode = next?.episode;
    }
    if (!episode) throw new InvalidListeningActionError('Listening episode not found');

    const state: ListeningActivityData = {
      schemaVersion: 1,
      episodeId: episode.id,
      contentVersion: this.contentVersion,
      cueIndex: 0,
      startedAt: context.now,
      updatedAt: context.now,
      completed: false
    };
    await this.progress.mark(episode.id, 0, false, this.contentVersion);
    return { state: state as unknown as JsonValue, status: 'active' };
  }

  async dispatch(
    state: JsonValue,
    action: JsonValue,
    context: { now: string }
  ): Promise<ActivityTransition> {
    const data = parseData(state);
    if (data.contentVersion !== this.contentVersion) {
      throw new ListeningContentChangedError(data.contentVersion, this.contentVersion);
    }
    const parsed = parseAction(action);
    const episode = this.episodeFor(data.episodeId);
    if (!episode) throw new InvalidListeningActionError('Listening episode not found');
    if (data.completed) {
      return { state: data as unknown as JsonValue, status: 'completed' };
    }

    if (parsed.type === 'advance') {
      const cueIndex = Math.min(data.cueIndex + 1, episode.cueCount);
      const completed = cueIndex >= episode.cueCount;
      const next: ListeningActivityData = {
        ...data,
        cueIndex,
        updatedAt: context.now,
        completed
      };
      await this.progress.mark(episode.id, cueIndex, completed, this.contentVersion);
      return {
        state: next as unknown as JsonValue,
        status: completed ? 'completed' : 'active'
      };
    }

    return { state: data as unknown as JsonValue, status: 'active' };
  }

  view(state: JsonValue): ListeningView {
    const data = parseData(state);
    if (data.contentVersion !== this.contentVersion) {
      throw new ListeningContentChangedError(data.contentVersion, this.contentVersion);
    }
    const episode = this.episodeFor(data.episodeId);
    if (!episode) throw new InvalidListeningActionError('Listening episode not found');
    const cues = flattenListeningCues(episode);
    const cue = cues[data.cueIndex] ?? null;
    return {
      episodeId: episode.id,
      title: episode.title,
      titleZh: episode.titleZh,
      aim: episode.aim,
      episodeIndex: this.course.episodes.findIndex((item) => item.id === episode.id),
      episodeTotal: this.course.episodes.length,
      optional: Boolean(episode.optional),
      newItemIds: [...episode.newItemIds],
      coreItemIds: [...episode.coreItemIds],
      cue,
      completed: data.completed,
      playedCues: data.cueIndex,
      cueTotal: episode.cueCount
    };
  }

  private episodeFor(episodeId: string): ListeningEpisode | undefined {
    return this.course.episodes.find((episode) => episode.id === episodeId);
  }
}

export function readListeningActivityData(state: JsonValue): ListeningActivityData | null {
  try {
    return parseData(state);
  } catch {
    return null;
  }
}
