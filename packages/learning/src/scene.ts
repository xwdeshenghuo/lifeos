import type { Clock } from '@lifeos/kernel';
import type { TaskResponse } from './answer-checker.js';
import type { EvidenceDraft } from './evidence.js';
import { gradeFromAttempt } from './evidence.js';
import type { LanguageEngine } from './language.js';

export interface SceneVendor {
  name: string;
  idn: string;
  zh: string;
}

export interface SceneItemSpec {
  id: string;
  idn: string;
  zh: string;
  /** Normalized layout coordinates; the renderer decides whether they become 2D or 3D. */
  x: number;
  y: number;
  price?: number;
  unit?: string;
  unitZh?: string;
}

export type SceneStepSpec =
  | {
      id: string;
      kind: 'select-item';
      prompt: string;
      itemId: string;
      hint?: string;
      why: string;
    }
  | {
      id: string;
      kind: 'say';
      prompt: string;
      accepted: string[];
      hint?: string;
      why: string;
    }
  | {
      id: string;
      kind: 'number';
      prompt: string;
      expected: number;
      hint?: string;
      why: string;
    };

export interface SceneTaskSpec {
  id: string;
  title: string;
  brief: string;
  itemIds?: string[];
  steps: SceneStepSpec[];
}

export interface SceneSpec {
  id: string;
  title: string;
  titleZh: string;
  vendor: SceneVendor;
  items: SceneItemSpec[];
  tasks: SceneTaskSpec[];
}

export type SceneResponse =
  | { kind: 'select'; itemId: string }
  | Extract<TaskResponse, { kind: 'text' | 'number' }>;

export type ScenePhase = 'open' | 'feedback' | 'completed';

export interface SceneLastAttempt {
  stepId: string;
  correct: boolean;
  response: string;
  at: string;
  attempt: number;
}

export interface SceneSessionState {
  schemaVersion: 1;
  sceneId: string;
  phase: ScenePhase;
  taskIndex: number;
  stepIndex: number;
  attempts: Record<string, number>;
  last: SceneLastAttempt | null;
  lastSelectedItemId: string | null;
  startedAt: string;
  updatedAt: string;
}

export interface SceneObjectView extends SceneItemSpec {
  selected: boolean;
}

export interface SceneStepView {
  id: string;
  kind: SceneStepSpec['kind'];
  prompt: string;
  hint?: string;
}

export interface SceneFeedbackView {
  correct: boolean;
  why: string;
  hint?: string;
  accepted: string[];
}

export interface SceneView {
  sceneId: string;
  title: string;
  titleZh: string;
  vendor: SceneVendor;
  objects: SceneObjectView[];
  task: { id: string; title: string; brief: string; index: number; total: number } | null;
  step: { id: string; kind: SceneStepSpec['kind']; prompt: string; hint?: string; index: number; total: number } | null;
  phase: ScenePhase;
  completed: boolean;
  feedback: SceneFeedbackView | null;
}

export interface SceneSubmitResult {
  state: SceneSessionState;
  correct: boolean;
  feedback: SceneFeedbackView;
  evidence: EvidenceDraft | null;
  view: SceneView;
}

export class SceneStepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SceneStepError';
  }
}

/**
 * Dialogue/scene task engine. It knows only semantic steps and never imports a
 * renderer. A 2D SVG/Canvas adapter or a Three.js adapter can both render SceneView.
 */
export class SceneEngine {
  constructor(
    readonly spec: SceneSpec,
    private readonly language: LanguageEngine,
    private readonly clock: Clock
  ) {}

  get totalSteps(): number {
    return this.spec.tasks.reduce((total, task) => total + task.steps.length, 0);
  }

  createState(): SceneSessionState {
    const now = this.clock.now();
    return {
      schemaVersion: 1,
      sceneId: this.spec.id,
      phase: 'open',
      taskIndex: 0,
      stepIndex: 0,
      attempts: {},
      last: null,
      lastSelectedItemId: null,
      startedAt: now,
      updatedAt: now
    };
  }

  currentTask(state: SceneSessionState): SceneTaskSpec | null {
    return this.spec.tasks[state.taskIndex] ?? null;
  }

  currentStep(state: SceneSessionState): SceneStepSpec | null {
    return this.currentTask(state)?.steps[state.stepIndex] ?? null;
  }

  submit(state: SceneSessionState, response: SceneResponse): SceneSubmitResult {
    if (state.phase === 'completed') throw new SceneStepError('Scene is already completed');
    const task = this.currentTask(state);
    const step = this.currentStep(state);
    if (!task || !step) throw new SceneStepError('No active scene step');
    if (state.phase === 'feedback' && state.last?.correct) {
      throw new SceneStepError('This step was already answered correctly');
    }

    const at = this.clock.now();
    const correct = this.evaluate(step, response);
    const attempt = (state.attempts[step.id] ?? 0) + 1;
    const raw = response.kind === 'select' ? response.itemId : response.value;
    const evidence: EvidenceDraft = {
      itemIds: [...(task.itemIds ?? [])],
      skill: 'scene',
      outcome: correct ? 'correct' : 'incorrect',
      grade: gradeFromAttempt({ correct, attempts: attempt }),
      at,
      source: 'scene',
      sourceId: this.spec.id,
      taskId: step.id,
      attempt
    };
    const next: SceneSessionState = {
      ...state,
      phase: 'feedback',
      attempts: { ...state.attempts, [step.id]: attempt },
      last: { stepId: step.id, correct, response: raw, at, attempt },
      lastSelectedItemId: response.kind === 'select' ? response.itemId : state.lastSelectedItemId,
      updatedAt: at
    };
    return { state: next, correct, feedback: this.feedbackFor(step, correct), evidence, view: this.view(next) };
  }

  advance(state: SceneSessionState): SceneSessionState {
    if (state.phase === 'completed') return state;
    if (state.phase !== 'feedback' || !state.last) throw new SceneStepError('Answer the step first');
    if (!state.last.correct) throw new SceneStepError('This step must be correct before advancing');

    const task = this.currentTask(state);
    if (!task) return state;
    const taskIndex =
      state.stepIndex + 1 >= task.steps.length ? state.taskIndex + 1 : state.taskIndex;
    const stepIndex = taskIndex === state.taskIndex ? state.stepIndex + 1 : 0;
    const completed = taskIndex >= this.spec.tasks.length;
    return {
      ...state,
      taskIndex,
      stepIndex,
      phase: completed ? 'completed' : 'open',
      last: null,
      updatedAt: this.clock.now()
    };
  }

  retry(state: SceneSessionState): SceneSessionState {
    if (state.phase !== 'feedback') throw new SceneStepError('Nothing to retry');
    if (state.last?.correct) throw new SceneStepError('A correct answer cannot be retried');
    return { ...state, phase: 'open', last: null, updatedAt: this.clock.now() };
  }

  view(state: SceneSessionState): SceneView {
    const task = this.currentTask(state);
    const step = this.currentStep(state);
    const feedback =
      state.phase === 'feedback' && task && step && state.last?.stepId === step.id
        ? this.feedbackFor(step, state.last.correct)
        : null;
    return {
      sceneId: this.spec.id,
      title: this.spec.title,
      titleZh: this.spec.titleZh,
      vendor: this.spec.vendor,
      objects: this.spec.items.map((item) => ({
        ...item,
        selected: item.id === state.lastSelectedItemId
      })),
      task: task
        ? {
            id: task.id,
            title: task.title,
            brief: task.brief,
            index: state.taskIndex,
            total: this.spec.tasks.length
          }
        : null,
      step: step
        ? {
            id: step.id,
            kind: step.kind,
            prompt: step.prompt,
            hint: step.hint,
            index: state.stepIndex,
            total: task?.steps.length ?? 0
          }
        : null,
      phase: state.phase,
      completed: state.phase === 'completed',
      feedback
    };
  }

  private evaluate(step: SceneStepSpec, response: SceneResponse): boolean {
    if (step.kind === 'select-item') {
      return response.kind === 'select' && response.itemId === step.itemId;
    }
    if (response.kind === 'select') return false;
    if (step.kind === 'number') {
      const actual = this.language.normalizeNumeric(response.value);
      const expected = this.language.normalizeNumeric(String(step.expected));
      return actual !== null && expected !== null && actual === expected;
    }
    const actual = this.language.normalize(response.value);
    return step.accepted.some((answer) => this.language.normalize(answer) === actual);
  }

  private feedbackFor(step: SceneStepSpec, correct: boolean): SceneFeedbackView {
    const accepted =
      step.kind === 'say'
        ? step.accepted
        : step.kind === 'number'
          ? [String(step.expected)]
          : [step.itemId];
    return { correct, why: step.why, hint: step.hint, accepted };
  }
}
