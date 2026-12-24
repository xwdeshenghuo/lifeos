import type {
  LessonFeedbackView,
  LessonSessionView,
  LessonSubmitOptions,
  LessonTaskView,
  SceneResponse,
  SceneView,
  TaskResponse
} from '@lifeos/learning';

export interface ThemeTokens {
  id: string;
  mode: 'light' | 'dark' | 'system';
  colors: {
    canvas: string;
    surface: string;
    surfaceRaised: string;
    ink: string;
    inkMuted: string;
    accent: string;
    accentSoft: string;
    success: string;
    warning: string;
    danger: string;
    focus: string;
  };
  typography: {
    body: string;
    display: string;
    mono?: string;
    size: {
      xs: string;
      sm: string;
      md: string;
      lg: string;
      xl: string;
    };
  };
  spacing: {
    xs: string;
    sm: string;
    md: string;
    lg: string;
    xl: string;
  };
  radii: {
    sm: string;
    md: string;
    lg: string;
    full: string;
  };
  motion: {
    fastMs: number;
    normalMs: number;
    slowMs: number;
  };
}

export interface PresentationContext {
  theme: ThemeTokens;
  reducedMotion: boolean;
  locale: string;
}

export interface SurfaceHandle {
  update(view: LessonSessionView): void;
  destroy(): void;
}

export interface LessonSurfaceActions {
  submit(response: TaskResponse, options?: LessonSubmitOptions): void;
  advance(): void;
  skip(): void;
  retry(): void;
  /** The UI is leaving; the kernel session remains resumable. */
  pause(): void;
}

/**
 * A replaceable lesson surface (for example React, vanilla DOM, or a canvas
 * prototype). It owns visual layout and input only; all state lives in LessonEngine.
 */
export interface LessonSurfaceAdapter {
  readonly id: string;
  readonly framework: string;
  mount(
    container: unknown,
    view: LessonSessionView,
    actions: LessonSurfaceActions,
    context: PresentationContext
  ): SurfaceHandle;
}

export interface TeachingInteractionActions {
  submit(response: TaskResponse): void;
}

export interface TeachingInteractionProps {
  task: LessonTaskView;
  feedback: LessonFeedbackView | null;
  actions: TeachingInteractionActions;
  context: PresentationContext;
}

export interface TeachingInteractionHandle {
  update(props: TeachingInteractionProps): void;
  destroy(): void;
}

/**
 * One adapter per task shape (choice, typing, token building...). A lesson
 * surface can swap one interaction component without changing content or evidence.
 */
export interface TeachingInteractionAdapter {
  readonly id: string;
  supports(task: LessonTaskView): boolean;
  mount(container: unknown, props: TeachingInteractionProps): TeachingInteractionHandle;
}

export interface SceneActions {
  submit(response: SceneResponse): void;
  advance(): void;
  retry(): void;
  pause(): void;
}

export interface SceneRenderHandle {
  update(view: SceneView): void;
  destroy(): void;
}

/**
 * A semantic scene renderer. 2D DOM/SVG/Canvas and 3D Three.js adapters can both
 * implement this port; neither knows about lesson scheduling or evidence.
 */
export interface SceneRendererAdapter {
  readonly id: string;
  readonly dimension: 2 | 3;
  mount(
    container: unknown,
    view: SceneView,
    actions: SceneActions,
    context: PresentationContext
  ): SceneRenderHandle;
}

export type PresentationEventType =
  | 'correct'
  | 'incorrect'
  | 'step-enter'
  | 'step-exit'
  | 'pause'
  | 'complete';

export interface PresentationEvent {
  type: PresentationEventType;
  targetId?: string;
}

export type MotionEffect = 'enter' | 'exit' | 'pulse' | 'shake' | 'highlight' | 'float' | 'fade' | 'none';

export interface MotionCue {
  target: string;
  effect: MotionEffect;
  durationMs: number;
  delayMs?: number;
  easing?: string;
}

/**
 * Optional animation policy port. A surface may use it, ignore it, or provide
 * any animation library behind it. Producing motion is never required to learn.
 */
export interface MotionDirectorAdapter {
  readonly id: string;
  plan(event: PresentationEvent, context: PresentationContext): MotionCue[];
}

/**
 * Accessibility is a data rule, not a renderer detail: reduced motion must not
 * depend on a particular animation library remembering to check the media query.
 */
export function applyMotionPreferences(
  cues: readonly MotionCue[],
  reducedMotion: boolean
): MotionCue[] {
  return cues.map((cue) => {
    if (!reducedMotion) return { ...cue };
    if (cue.effect === 'fade' || cue.effect === 'none') {
      return { ...cue, durationMs: Math.min(cue.durationMs, 120), delayMs: 0 };
    }
    return {
      ...cue,
      effect: 'fade',
      durationMs: Math.min(cue.durationMs, 120),
      delayMs: 0
    };
  });
}
