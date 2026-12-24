import type { Clock } from '@lifeos/kernel';
import type {
  Bongkar,
  DialogueLine,
  Lab,
  Lesson,
  PatternItem,
  Phrase,
  Pronunciation,
  StreetNote,
  Task,
  Variant,
  VocabItem,
  WordFamily
} from './content.js';
import type { AnswerEvaluation, TaskResponse } from './answer-checker.js';
import { evaluateTask } from './answer-checker.js';
import type { EvidenceDraft } from './evidence.js';
import { gradeFromAttempt } from './evidence.js';
import type { LanguageEngine } from './language.js';

export type LessonStageId = 'arrive' | 'bongkar' | 'lab' | 'listen' | 'produce' | 'transfer' | 'exit';

export const LESSON_STAGES: Array<{ id: LessonStageId; label: string }> = [
  { id: 'arrive', label: '到达' },
  { id: 'bongkar', label: '拆句' },
  { id: 'lab', label: '实验室' },
  { id: 'listen', label: '耳朵' },
  { id: 'produce', label: '开口' },
  { id: 'transfer', label: '迁移' },
  { id: 'exit', label: '出门条' }
];

export type LessonStep =
  | { id: string; stage: LessonStageId; kind: 'read' }
  | { id: string; stage: LessonStageId; kind: 'lab' }
  | { id: string; stage: LessonStageId; kind: 'task'; task: Task };

export type LessonPhase = 'open' | 'feedback' | 'completed';

export interface LessonLastAttempt {
  taskId: string;
  correct: boolean;
  response: string;
  normalizedResponse: string;
  at: string;
  attempt: number;
}

export interface LessonSessionState {
  schemaVersion: 1;
  lessonId: number;
  contentVersion: string;
  phase: LessonPhase;
  stepIndex: number;
  attempts: Record<string, number>;
  last: LessonLastAttempt | null;
  startedAt: string;
  updatedAt: string;
}

export interface LessonTaskView {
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
  gate: boolean;
  numeric: boolean;
}

export interface LessonFeedbackView {
  correct: boolean;
  why: string;
  hint?: string;
  accepted: string[];
}

export interface LessonStepView {
  id: string;
  stage: LessonStageId;
  kind: LessonStep['kind'];
  task?: LessonTaskView;
}

export interface LessonContentView {
  subtitle: string;
  minutes: number;
  canDo: string[];
  hook: Phrase;
  dialogue: DialogueLine[];
  bongkar: Bongkar;
  lab: Lab;
  vocab: VocabItem[];
  patterns: PatternItem[];
  wordFamily?: WordFamily;
  variants?: Variant[];
  streetNote?: StreetNote;
  culture?: string;
  pronunciation?: Pronunciation;
}

export interface LessonSessionView {
  lessonId: number;
  title: string;
  titleZh: string;
  place: string;
  placeZh: string;
  content: LessonContentView;
  stage: LessonStageId;
  stageLabel: string;
  stageIndex: number;
  stageCount: number;
  phase: LessonPhase;
  step: LessonStepView | null;
  stepIndex: number;
  stepCount: number;
  progressPercent: number;
  completed: boolean;
  canSkip: boolean;
  gate: boolean;
  attempts: number;
  feedback: LessonFeedbackView | null;
}

export interface LessonSubmitOptions {
  hintUsed?: boolean;
  latencyMs?: number;
  fast?: boolean;
}

export interface LessonSubmitResult {
  state: LessonSessionState;
  correct: boolean;
  feedback: LessonFeedbackView;
  evidence: EvidenceDraft | null;
  view: LessonSessionView;
}

export class LessonStepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LessonStepError';
  }
}

/**
 * Deterministic, UI-free lesson state machine.
 * Reads, labs and tasks are generated from the authored lesson; answers are
 * checked by the injected language engine. Every surface (CLI, React, Canvas)
 * can drive the same state through submit/advance/skip/retry.
 */
export class LessonEngine {
  readonly steps: LessonStep[];

  constructor(
    readonly lesson: Lesson,
    private readonly language: LanguageEngine,
    private readonly clock: Clock,
    readonly contentVersion: string
  ) {
    this.steps = [
      { id: 'arrive', stage: 'arrive', kind: 'read' },
      { id: 'bongkar', stage: 'bongkar', kind: 'read' },
      { id: 'lab', stage: 'lab', kind: 'lab' },
      ...lesson.ear.map((task): LessonStep => ({ id: task.id, stage: 'listen', kind: 'task', task })),
      ...lesson.produce.map((task): LessonStep => ({ id: task.id, stage: 'produce', kind: 'task', task })),
      ...lesson.transfer.map((task): LessonStep => ({ id: task.id, stage: 'transfer', kind: 'task', task })),
      ...lesson.exit.map((task): LessonStep => ({ id: task.id, stage: 'exit', kind: 'task', task }))
    ];
  }

  createState(): LessonSessionState {
    const now = this.clock.now();
    return {
      schemaVersion: 1,
      lessonId: this.lesson.id,
      contentVersion: this.contentVersion,
      phase: 'open',
      stepIndex: 0,
      attempts: {},
      last: null,
      startedAt: now,
      updatedAt: now
    };
  }

  currentStep(state: LessonSessionState): LessonStep | null {
    return this.steps[state.stepIndex] ?? null;
  }

  currentTask(state: LessonSessionState): Task | null {
    const step = this.currentStep(state);
    return step && step.kind === 'task' ? step.task : null;
  }

  submit(
    state: LessonSessionState,
    response: TaskResponse,
    options: LessonSubmitOptions = {}
  ): LessonSubmitResult {
    if (state.phase === 'completed') throw new LessonStepError('Lesson is already completed');
    const step = this.currentStep(state);
    if (!step || step.kind !== 'task') throw new LessonStepError('Current step is not a task');
    if (state.phase === 'feedback' && state.last?.correct) {
      throw new LessonStepError('This task was already answered correctly');
    }

    const task = step.task;
    const at = this.clock.now();
    const evaluation: AnswerEvaluation = evaluateTask(task, response, this.language);
    const attempt = (state.attempts[task.id] ?? 0) + 1;

    const evidence: EvidenceDraft = {
      itemIds: [...task.itemIds],
      skill: task.evidence,
      outcome: evaluation.correct ? 'correct' : 'incorrect',
      grade: gradeFromAttempt({
        correct: evaluation.correct,
        attempts: attempt,
        hintUsed: options.hintUsed,
        fast: options.fast
      }),
      at,
      source: 'lesson',
      lessonId: this.lesson.id,
      taskId: task.id,
      ...(options.latencyMs !== undefined ? { latencyMs: options.latencyMs } : {}),
      ...(options.hintUsed !== undefined ? { hintUsed: options.hintUsed } : {}),
      attempt,
      contentVersion: this.contentVersion
    };

    const next: LessonSessionState = {
      ...state,
      phase: 'feedback',
      attempts: { ...state.attempts, [task.id]: attempt },
      last: {
        taskId: task.id,
        correct: evaluation.correct,
        response: response.kind === 'tokens' ? response.value.join(' ') : response.value,
        normalizedResponse: evaluation.normalizedResponse,
        at,
        attempt
      },
      updatedAt: at
    };

    return {
      state: next,
      correct: evaluation.correct,
      feedback: this.feedbackFor(task, evaluation.correct),
      evidence,
      view: this.view(next)
    };
  }

  advance(state: LessonSessionState): LessonSessionState {
    if (state.phase === 'completed') return state;
    const step = this.currentStep(state);
    if (!step) return { ...state, phase: 'completed', last: null, updatedAt: this.clock.now() };

    if (step.kind === 'task') {
      if (state.phase !== 'feedback' || !state.last) throw new LessonStepError('Answer the task first');
      if (step.task.gate && !state.last.correct) {
        throw new LessonStepError('A gate task must be answered correctly; use retry()');
      }
    }

    return this.moveNext(state);
  }

  skip(state: LessonSessionState): LessonSessionState {
    if (state.phase === 'completed') return state;
    const step = this.currentStep(state);
    if (!step || step.kind !== 'task') throw new LessonStepError('Only a non-gate task can be skipped');
    if (step.task.gate) throw new LessonStepError('A gate task cannot be skipped');
    return this.moveNext(state);
  }

  retry(state: LessonSessionState): LessonSessionState {
    if (state.phase !== 'feedback') throw new LessonStepError('Nothing to retry');
    if (state.last?.correct) throw new LessonStepError('A correct answer cannot be retried');
    return { ...state, phase: 'open', last: null, updatedAt: this.clock.now() };
  }

  private contentView(): LessonContentView {
    const lesson = this.lesson;
    return {
      subtitle: lesson.subtitle,
      minutes: lesson.minutes,
      canDo: lesson.canDo,
      hook: lesson.hook,
      dialogue: lesson.dialogue,
      bongkar: lesson.bongkar,
      lab: lesson.lab,
      vocab: lesson.vocab,
      patterns: lesson.patterns,
      ...(lesson.wordFamily ? { wordFamily: lesson.wordFamily } : {}),
      ...(lesson.variants ? { variants: lesson.variants } : {}),
      ...(lesson.streetNote ? { streetNote: lesson.streetNote } : {}),
      ...(lesson.culture ? { culture: lesson.culture } : {}),
      ...(lesson.pronunciation ? { pronunciation: lesson.pronunciation } : {})
    };
  }

  view(state: LessonSessionState): LessonSessionView {
    const step = this.currentStep(state);
    const stageId = step?.stage ?? 'exit';
    const stageIndex = LESSON_STAGES.findIndex((stage) => stage.id === stageId);
    const currentTask = step?.kind === 'task' ? step.task : null;
    const attempts = currentTask ? (state.attempts[currentTask.id] ?? 0) : 0;
    const feedback =
      state.phase === 'feedback' && currentTask && state.last?.taskId === currentTask.id
        ? this.feedbackFor(currentTask, state.last.correct)
        : null;

    return {
      lessonId: this.lesson.id,
      title: this.lesson.title,
      titleZh: this.lesson.titleZh,
      place: this.lesson.place,
      placeZh: this.lesson.placeZh,
      content: this.contentView(),
      stage: stageId,
      stageLabel: LESSON_STAGES[Math.max(0, stageIndex)]?.label ?? '出门条',
      stageIndex: Math.max(0, stageIndex),
      stageCount: LESSON_STAGES.length,
      phase: state.phase,
      step: step
        ? {
            id: step.id,
            stage: step.stage,
            kind: step.kind,
            task: currentTask ? this.taskView(currentTask) : undefined
          }
        : null,
      stepIndex: state.stepIndex,
      stepCount: this.steps.length,
      progressPercent: Math.round(
        (Math.min(state.stepIndex, this.steps.length) / Math.max(1, this.steps.length)) * 100
      ),
      completed: state.phase === 'completed',
      canSkip: Boolean(currentTask && !currentTask.gate),
      gate: Boolean(currentTask?.gate),
      attempts,
      feedback
    };
  }

  private moveNext(state: LessonSessionState): LessonSessionState {
    const stepIndex = state.stepIndex + 1;
    const completed = stepIndex >= this.steps.length;
    return {
      ...state,
      stepIndex,
      phase: completed ? 'completed' : 'open',
      last: null,
      updatedAt: this.clock.now()
    };
  }

  private taskView(task: Task): LessonTaskView {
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
      gate: Boolean(task.gate),
      numeric: Boolean(task.numeric)
    };
  }

  private feedbackFor(task: Task, correct: boolean): LessonFeedbackView {
    return {
      correct,
      why: task.why,
      hint: task.hint,
      accepted: task.answer
    };
  }
}
