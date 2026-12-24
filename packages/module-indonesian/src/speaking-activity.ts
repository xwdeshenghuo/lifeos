import type { ActivityProvider, ActivityTransition, JsonValue } from '@lifeos/kernel';
import {
  flattenSpeakingSteps,
  type SpeakingCourse,
  type SpeakingEpisode,
  type SpeakingView
} from '@lifeos/learning';
import type { ListeningProgressService } from './listening-progress.js';
import type { SpeakingProgressService } from './speaking-progress.js';

export interface SpeakingActivityData {
  schemaVersion: 1;
  episodeId: string;
  contentVersion: string;
  stepIndex: number;
  startedAt: string;
  updatedAt: string;
  completed: boolean;
}

export class SpeakingContentChangedError extends Error {
  constructor(public readonly savedVersion: string, public readonly currentVersion: string) {
    super(`Speaking content changed (${savedVersion} -> ${currentVersion}); start a new session`);
    this.name = 'SpeakingContentChangedError';
  }
}

export class InvalidSpeakingActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidSpeakingActionError';
  }
}

type SpeakingAction = { type: 'advance' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseEpisodeId(input: JsonValue | undefined): string | undefined {
  if (input === null || input === undefined) return undefined;
  if (!isRecord(input)) throw new InvalidSpeakingActionError('Speaking start input must be an object');
  if (input.episodeId === undefined) return undefined;
  if (typeof input.episodeId !== 'string' || input.episodeId.length === 0) {
    throw new InvalidSpeakingActionError('episodeId must be a non-empty string');
  }
  return input.episodeId;
}

function parseAction(action: JsonValue): SpeakingAction {
  if (!isRecord(action) || typeof action.type !== 'string') {
    throw new InvalidSpeakingActionError('Speaking action requires a type');
  }
  if (action.type === 'advance') return { type: 'advance' };
  throw new InvalidSpeakingActionError(`Unknown speaking action: ${action.type}`);
}

function parseData(state: JsonValue): SpeakingActivityData {
  if (!isRecord(state) || state.schemaVersion !== 1) {
    throw new InvalidSpeakingActionError('Unsupported speaking session state');
  }
  if (
    typeof state.episodeId !== 'string' ||
    typeof state.contentVersion !== 'string' ||
    typeof state.stepIndex !== 'number' ||
    !Number.isInteger(state.stepIndex) ||
    state.stepIndex < 0 ||
    typeof state.startedAt !== 'string' ||
    typeof state.updatedAt !== 'string' ||
    typeof state.completed !== 'boolean'
  ) {
    throw new InvalidSpeakingActionError('Malformed speaking session state');
  }
  return state as unknown as SpeakingActivityData;
}

/**
 * Optional speaking path. It only advances through prompt/model steps; there
 * is no answer, score, microphone, or gate. The learner may speak in the pause
 * or simply listen.
 */
export class SpeakingActivityProvider implements ActivityProvider {
  readonly type = 'speak';
  readonly version = '1';

  constructor(
    private readonly course: SpeakingCourse,
    private readonly progress: SpeakingProgressService,
    private readonly contentVersion: string,
    private readonly listeningProgress?: ListeningProgressService
  ) {}

  async start(input: JsonValue | undefined, context: { now: string }): Promise<ActivityTransition> {
    const requested = parseEpisodeId(input);
    let episode: SpeakingEpisode | undefined;
    if (requested) {
      episode = this.course.episodes.find((item) => item.id === requested);
    } else {
      const completedListening = this.listeningProgress
        ? new Set(
            (await this.listeningProgress.list())
              .filter((record) => record.completed)
              .map((record) => record.episodeId)
          )
        : undefined;
      episode = (await this.progress.nextEpisode(this.course, completedListening))?.episode;
    }
    if (!episode) throw new InvalidSpeakingActionError('Speaking episode not found');

    const state: SpeakingActivityData = {
      schemaVersion: 1,
      episodeId: episode.id,
      contentVersion: this.contentVersion,
      stepIndex: 0,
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
      throw new SpeakingContentChangedError(data.contentVersion, this.contentVersion);
    }
    parseAction(action);
    const episode = this.episodeFor(data.episodeId);
    if (!episode) throw new InvalidSpeakingActionError('Speaking episode not found');
    if (data.completed) {
      return { state: data as unknown as JsonValue, status: 'completed' };
    }

    const stepIndex = Math.min(data.stepIndex + 1, episode.cueCount);
    const completed = stepIndex >= episode.cueCount;
    const next: SpeakingActivityData = {
      ...data,
      stepIndex,
      updatedAt: context.now,
      completed
    };
    await this.progress.mark(episode.id, stepIndex, completed, this.contentVersion);
    return {
      state: next as unknown as JsonValue,
      status: completed ? 'completed' : 'active'
    };
  }

  view(state: JsonValue): SpeakingView {
    const data = parseData(state);
    if (data.contentVersion !== this.contentVersion) {
      throw new SpeakingContentChangedError(data.contentVersion, this.contentVersion);
    }
    const episode = this.episodeFor(data.episodeId);
    if (!episode) throw new InvalidSpeakingActionError('Speaking episode not found');
    const steps = flattenSpeakingSteps(episode);
    return {
      episodeId: episode.id,
      title: episode.title,
      titleZh: episode.titleZh,
      aim: episode.aim,
      episodeIndex: this.course.episodes.findIndex((item) => item.id === episode.id),
      episodeTotal: this.course.episodes.length,
      optional: Boolean(episode.optional),
      newItemIds: [],
      coreItemIds: [],
      cue: steps[data.stepIndex] ?? null,
      completed: data.completed,
      playedCues: data.stepIndex,
      cueTotal: episode.cueCount
    };
  }

  private episodeFor(episodeId: string): SpeakingEpisode | undefined {
    return this.course.episodes.find((episode) => episode.id === episodeId);
  }
}

export function readSpeakingActivityData(state: JsonValue): SpeakingActivityData | null {
  try {
    return parseData(state);
  } catch {
    return null;
  }
}
