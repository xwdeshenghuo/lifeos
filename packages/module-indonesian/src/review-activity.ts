import type {
  ActivityContext,
  ActivityProvider,
  ActivityTransition,
  Clock,
  JsonValue
} from '@lifeos/kernel';
import { evaluateTask } from '@lifeos/learning';
import type {
  AdaptiveEngine,
  CourseCatalog,
  EvidenceDraft,
  LanguageEngine,
  MemoryReviewService,
  Task,
  TaskResponse
} from '@lifeos/learning';
import { gradeFromAttempt } from '@lifeos/learning';
import type { EvidenceRecorder } from './evidence-store.js';

export interface ReviewTaskRef {
  itemId: string;
  taskId: string;
  lessonId: number;
}

export interface ReviewLastAttempt {
  itemId: string;
  taskId: string;
  correct: boolean;
  response: string;
  normalizedResponse: string;
  at: string;
  attempt: number;
}

export interface ReviewResult {
  itemId: string;
  taskId: string;
  correct: boolean;
  at: string;
  attempt: number;
}

export type ReviewPhase = 'open' | 'feedback' | 'completed';

export interface ReviewActivityData {
  schemaVersion: 1;
  items: ReviewTaskRef[];
  index: number;
  phase: ReviewPhase;
  attempts: Record<string, number>;
  last: ReviewLastAttempt | null;
  results: ReviewResult[];
  startedAt: string;
  updatedAt: string;
}

export interface ReviewTaskView {
  id: string;
  type: Task['type'];
  prompt: string;
  scenario?: string;
  choices?: Array<{ text: string; zh?: string; audio?: string }>;
  tokens?: string[];
  audio?: string;
  voice?: Task['voice'];
  hint?: string;
  evidence: Task['evidence'];
  numeric: boolean;
}

export interface ReviewFeedbackView {
  correct: boolean;
  why: string;
  hint?: string;
  accepted: string[];
}

export interface ReviewActivityView {
  phase: ReviewPhase;
  completed: boolean;
  index: number;
  total: number;
  remaining: number;
  current: { ref: ReviewTaskRef; task: ReviewTaskView; attempts: number } | null;
  feedback: ReviewFeedbackView | null;
}

export class InvalidReviewActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidReviewActionError';
  }
}

type ReviewAction =
  | { type: 'submit'; response: TaskResponse }
  | { type: 'advance' }
  | { type: 'retry' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseLimit(input: JsonValue | undefined): number {
  if (!isRecord(input) || input.limit === undefined) return 5;
  if (typeof input.limit !== 'number' || !Number.isInteger(input.limit)) {
    throw new InvalidReviewActionError('Review input limit must be an integer');
  }
  return Math.max(1, Math.min(20, input.limit));
}

function parseResponse(value: unknown): TaskResponse {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new InvalidReviewActionError('Submit action requires a response');
  }
  if (value.kind === 'tokens') {
    if (!Array.isArray(value.value) || !value.value.every((item) => typeof item === 'string')) {
      throw new InvalidReviewActionError('Token response must be an array of strings');
    }
    return { kind: 'tokens', value: value.value };
  }
  if (!['choice', 'text', 'number'].includes(value.kind) || typeof value.value !== 'string') {
    throw new InvalidReviewActionError('Unsupported task response');
  }
  return { kind: value.kind as 'choice' | 'text' | 'number', value: value.value };
}

function parseAction(action: JsonValue): ReviewAction {
  if (!isRecord(action) || typeof action.type !== 'string') {
    throw new InvalidReviewActionError('Review action requires a type');
  }
  if (action.type === 'advance' || action.type === 'retry') return { type: action.type };
  if (action.type === 'submit') {
    return { type: 'submit', response: parseResponse(action.response) };
  }
  throw new InvalidReviewActionError(`Unknown review action: ${action.type}`);
}

function parseData(state: JsonValue): ReviewActivityData {
  if (!isRecord(state) || state.schemaVersion !== 1) {
    throw new InvalidReviewActionError('Unsupported review session state');
  }
  if (!Array.isArray(state.items) || typeof state.index !== 'number' || typeof state.phase !== 'string') {
    throw new InvalidReviewActionError('Review session state is malformed');
  }
  return state as unknown as ReviewActivityData;
}

export function readReviewActivityData(state: JsonValue): ReviewActivityData | null {
  try {
    return parseData(state);
  } catch {
    return null;
  }
}

/**
 * A due-item review session. It is a separate activity type from lessons so the
 * planner can offer "just one review" without creating task debt or streaks.
 */
export class ReviewActivityProvider implements ActivityProvider {
  readonly type = 'review';
  readonly version = '1';

  constructor(
    private readonly catalog: CourseCatalog,
    private readonly language: LanguageEngine,
    private readonly clock: Clock,
    private readonly adaptive: AdaptiveEngine,
    private readonly evidence: EvidenceRecorder,
    private readonly memory: MemoryReviewService
  ) {}

  async preview(now: string, limit = 5): Promise<ReviewTaskRef[]> {
    const dueItems = await this.memory.dueItems(now, 100);
    const evidence = await this.evidence.list();
    const candidates = this.adaptive.selectReviewTasks({ dueItems, evidence, limit });
    return candidates.map((candidate) => ({
      itemId: candidate.itemId,
      taskId: candidate.occurrence.task.id,
      lessonId: candidate.occurrence.lessonId
    }));
  }

  async start(input: JsonValue, context: ActivityContext): Promise<ActivityTransition> {
    const limit = parseLimit(input);
    const now = context.now;
    const items = await this.preview(now, limit);
    const data: ReviewActivityData = {
      schemaVersion: 1,
      items,
      index: 0,
      phase: items.length > 0 ? 'open' : 'completed',
      attempts: {},
      last: null,
      results: [],
      startedAt: now,
      updatedAt: now
    };
    return {
      state: data as unknown as JsonValue,
      status: data.phase === 'completed' ? 'completed' : 'active'
    };
  }

  async dispatch(state: JsonValue, action: JsonValue, context: ActivityContext): Promise<ActivityTransition> {
    const data = parseData(state);
    const parsed = parseAction(action);
    let next: ReviewActivityData;

    if (parsed.type === 'submit') {
      if (data.phase === 'completed') throw new InvalidReviewActionError('Review is already completed');
      const ref = data.items[data.index];
      if (!ref) throw new InvalidReviewActionError('No current review item');
      if (data.phase === 'feedback' && data.last?.correct) {
        throw new InvalidReviewActionError('This review task was already answered correctly');
      }
      const occurrence = this.catalog.getTask(ref.taskId);
      if (!occurrence) throw new InvalidReviewActionError(`Review task not found: ${ref.taskId}`);
      const task = occurrence.task;
      const at = context.now;
      const evaluation = evaluateTask(task, parsed.response, this.language);
      const attempt = (data.attempts[task.id] ?? 0) + 1;
      const evidence: EvidenceDraft = {
        itemIds: task.itemIds.length > 0 ? [...task.itemIds] : [ref.itemId],
        skill: task.evidence,
        outcome: evaluation.correct ? 'correct' : 'incorrect',
        grade: gradeFromAttempt({ correct: evaluation.correct, attempts: attempt }),
        at,
        source: 'review',
        sourceId: 'review',
        lessonId: ref.lessonId,
        taskId: task.id,
        attempt
      };
      await this.evidence.record(evidence);
      await this.memory.recordEvidence(evidence);

      next = {
        ...data,
        phase: 'feedback',
        attempts: { ...data.attempts, [task.id]: attempt },
        last: {
          itemId: ref.itemId,
          taskId: task.id,
          correct: evaluation.correct,
          response: parsed.response.kind === 'tokens'
            ? parsed.response.value.join(' ')
            : parsed.response.value,
          normalizedResponse: evaluation.normalizedResponse,
          at,
          attempt
        },
        results: [
          ...data.results,
          {
            itemId: ref.itemId,
            taskId: task.id,
            correct: evaluation.correct,
            at,
            attempt
          }
        ],
        updatedAt: at
      };
    } else if (parsed.type === 'advance') {
      if (data.phase !== 'feedback') throw new InvalidReviewActionError('Answer the review task first');
      const nextIndex = data.index + 1;
      const completed = nextIndex >= data.items.length;
      next = {
        ...data,
        index: nextIndex,
        phase: completed ? 'completed' : 'open',
        last: null,
        updatedAt: context.now
      };
    } else {
      if (data.phase !== 'feedback') throw new InvalidReviewActionError('Nothing to retry');
      if (data.last?.correct) throw new InvalidReviewActionError('A correct answer cannot be retried');
      next = { ...data, phase: 'open', last: null, updatedAt: context.now };
    }

    return {
      state: next as unknown as JsonValue,
      status: next.phase === 'completed' ? 'completed' : 'active'
    };
  }

  view(state: JsonValue): ReviewActivityView {
    const data = parseData(state);
    const ref = data.phase === 'completed' ? undefined : data.items[data.index];
    const occurrence = ref ? this.catalog.getTask(ref.taskId) : undefined;
    const task = occurrence?.task;
    const remaining = Math.max(0, data.items.length - data.index);
    const feedback =
      data.phase === 'feedback' && task && data.last?.taskId === task.id
        ? {
            correct: data.last.correct,
            why: task.why,
            hint: task.hint,
            accepted: task.answer
          }
        : null;

    return {
      phase: data.phase,
      completed: data.phase === 'completed',
      index: data.index,
      total: data.items.length,
      remaining,
      current: ref && task
        ? {
            ref,
            task: this.taskView(task),
            attempts: data.attempts[task.id] ?? 0
          }
        : null,
      feedback
    };
  }

  private taskView(task: Task): ReviewTaskView {
    return {
      id: task.id,
      type: task.type,
      prompt: task.prompt,
      scenario: task.scenario,
      choices: task.choices?.map((choice) => ({
        text: choice.text,
        zh: choice.zh,
        audio: choice.audio
      })),
      tokens: task.tokens,
      audio: task.audio,
      voice: task.voice,
      hint: task.hint,
      evidence: task.evidence,
      numeric: Boolean(task.numeric)
    };
  }
}
