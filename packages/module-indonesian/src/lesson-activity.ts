import type {
  ActivityProvider,
  ActivityTransition,
  Clock,
  JsonValue
} from '@lifeos/kernel';
import { LessonEngine } from '@lifeos/learning';
import type {
  CourseCatalog,
  LanguageEngine,
  LessonSessionState,
  LessonSessionView,
  LessonSubmitOptions,
  TaskResponse
} from '@lifeos/learning';
import type { EvidenceRecorder } from './evidence-store.js';
import type { MemoryReviewService } from '@lifeos/learning';
import type { ProgressService } from './progress.js';

export interface LessonActivityData {
  schemaVersion: 1;
  lessonId: number;
  contentVersion: string;
  engine: LessonSessionState;
}

export class LessonContentChangedError extends Error {
  constructor(public readonly savedVersion: string, public readonly currentVersion: string) {
    super(`Lesson content changed (${savedVersion} -> ${currentVersion}); start a new session`);
    this.name = 'LessonContentChangedError';
  }
}

export class InvalidLessonActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidLessonActionError';
  }
}

type LessonAction =
  | { type: 'submit'; response: TaskResponse; options?: LessonSubmitOptions }
  | { type: 'advance' }
  | { type: 'skip' }
  | { type: 'retry' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseLessonId(input: JsonValue | undefined): number {
  if (!isRecord(input) || typeof input.lessonId !== 'number' || !Number.isInteger(input.lessonId)) {
    throw new InvalidLessonActionError('Lesson activity input requires integer lessonId');
  }
  return input.lessonId;
}

function parseResponse(value: unknown): TaskResponse {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new InvalidLessonActionError('Submit action requires a response');
  }
  if (value.kind === 'tokens') {
    if (!Array.isArray(value.value) || !value.value.every((item) => typeof item === 'string')) {
      throw new InvalidLessonActionError('Token response must be an array of strings');
    }
    return { kind: 'tokens', value: value.value };
  }
  if (!['choice', 'text', 'number'].includes(value.kind) || typeof value.value !== 'string') {
    throw new InvalidLessonActionError('Unsupported task response');
  }
  return { kind: value.kind as 'choice' | 'text' | 'number', value: value.value };
}

function parseOptions(value: unknown): LessonSubmitOptions | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new InvalidLessonActionError('Submit options must be an object');
  const options: LessonSubmitOptions = {};
  if (value.hintUsed !== undefined) {
    if (typeof value.hintUsed !== 'boolean') throw new InvalidLessonActionError('hintUsed must be boolean');
    options.hintUsed = value.hintUsed;
  }
  if (value.fast !== undefined) {
    if (typeof value.fast !== 'boolean') throw new InvalidLessonActionError('fast must be boolean');
    options.fast = value.fast;
  }
  if (value.latencyMs !== undefined) {
    if (typeof value.latencyMs !== 'number' || !Number.isFinite(value.latencyMs)) {
      throw new InvalidLessonActionError('latencyMs must be a finite number');
    }
    options.latencyMs = value.latencyMs;
  }
  return options;
}

function parseAction(action: JsonValue): LessonAction {
  if (!isRecord(action) || typeof action.type !== 'string') {
    throw new InvalidLessonActionError('Lesson action requires a type');
  }
  if (action.type === 'advance' || action.type === 'skip' || action.type === 'retry') {
    return { type: action.type };
  }
  if (action.type === 'submit') {
    return {
      type: 'submit',
      response: parseResponse(action.response),
      options: parseOptions(action.options)
    };
  }
  throw new InvalidLessonActionError(`Unknown lesson action: ${action.type}`);
}

function parseData(state: JsonValue): LessonActivityData {
  if (!isRecord(state)) throw new InvalidLessonActionError('Lesson session state must be an object');
  if (state.schemaVersion !== 1) throw new InvalidLessonActionError('Unsupported lesson session schema');
  if (typeof state.lessonId !== 'number' || typeof state.contentVersion !== 'string') {
    throw new InvalidLessonActionError('Lesson session state is malformed');
  }
  if (!isRecord(state.engine)) throw new InvalidLessonActionError('Lesson engine state is missing');
  if (state.engine.schemaVersion !== 1 || state.engine.lessonId !== state.lessonId) {
    throw new InvalidLessonActionError('Lesson engine state does not match its session');
  }
  return state as unknown as LessonActivityData;
}

export function readLessonActivityData(state: JsonValue): LessonActivityData | null {
  try {
    return parseData(state);
  } catch {
    return null;
  }
}

/**
 * Bridges the pure lesson engine to the kernel's resumable session service.
 * It records evidence only when the learner submits an answer.
 */
export class LessonActivityProvider implements ActivityProvider {
  readonly type = 'lesson';
  readonly version = '1';

  private readonly engines = new Map<number, LessonEngine>();

  constructor(
    private readonly catalog: CourseCatalog,
    private readonly language: LanguageEngine,
    private readonly clock: Clock,
    private readonly contentVersion: string,
    private readonly evidence: EvidenceRecorder,
    private readonly memory: MemoryReviewService,
    private readonly progress: ProgressService
  ) {}

  engineFor(lessonId: number): LessonEngine {
    const cached = this.engines.get(lessonId);
    if (cached) return cached;
    const lesson = this.catalog.getLesson(lessonId);
    const engine = new LessonEngine(lesson, this.language, this.clock, this.contentVersion);
    this.engines.set(lessonId, engine);
    return engine;
  }

  async start(input: JsonValue): Promise<ActivityTransition> {
    const lessonId = parseLessonId(input);
    const engine = this.engineFor(lessonId);
    const data: LessonActivityData = {
      schemaVersion: 1,
      lessonId,
      contentVersion: this.contentVersion,
      engine: engine.createState()
    };
    return { state: data as unknown as JsonValue, status: 'active' };
  }

  async dispatch(state: JsonValue, action: JsonValue): Promise<ActivityTransition> {
    const data = parseData(state);
    if (data.contentVersion !== this.contentVersion) {
      throw new LessonContentChangedError(data.contentVersion, this.contentVersion);
    }
    const engine = this.engineFor(data.lessonId);
    const parsed = parseAction(action);
    let next: LessonSessionState;

    if (parsed.type === 'submit') {
      const result = engine.submit(data.engine, parsed.response, parsed.options);
      if (result.evidence) {
        await this.evidence.record(result.evidence);
        await this.memory.recordEvidence(result.evidence);
      }
      next = result.state;
    } else if (parsed.type === 'advance') {
      next = engine.advance(data.engine);
    } else if (parsed.type === 'skip') {
      next = engine.skip(data.engine);
    } else {
      next = engine.retry(data.engine);
    }

    if (next.phase === 'completed') {
      await this.progress.markCompleted(data.lessonId, this.contentVersion);
    }

    const nextData: LessonActivityData = { ...data, engine: next };
    return {
      state: nextData as unknown as JsonValue,
      status: next.phase === 'completed' ? 'completed' : 'active'
    };
  }

  view(state: JsonValue): LessonSessionView {
    const data = parseData(state);
    if (data.contentVersion !== this.contentVersion) {
      throw new LessonContentChangedError(data.contentVersion, this.contentVersion);
    }
    return this.engineFor(data.lessonId).view(data.engine);
  }
}
