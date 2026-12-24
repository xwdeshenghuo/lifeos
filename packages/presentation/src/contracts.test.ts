import { describe, expect, it } from 'vitest';
import type { LessonSessionView } from '@lifeos/learning';
import {
  applyMotionPreferences,
  type LessonSurfaceAdapter,
  type MotionCue,
  type SceneRendererAdapter,
  type TeachingInteractionAdapter
} from './index.js';

const theme = {
  id: 'test',
  mode: 'light',
  colors: {
    canvas: '#fff',
    surface: '#fff',
    surfaceRaised: '#fafafa',
    ink: '#111',
    inkMuted: '#666',
    accent: '#345',
    accentSoft: '#def',
    success: '#182',
    warning: '#a60',
    danger: '#b22',
    focus: '#08f'
  },
  typography: {
    body: 'sans-serif',
    display: 'serif',
    size: { xs: '12px', sm: '14px', md: '16px', lg: '20px', xl: '28px' }
  },
  spacing: { xs: '4px', sm: '8px', md: '12px', lg: '20px', xl: '32px' },
  radii: { sm: '4px', md: '8px', lg: '16px', full: '999px' },
  motion: { fastMs: 80, normalMs: 180, slowMs: 320 }
} as const;

describe('presentation ports', () => {
  it('keeps lesson, interaction and scene adapters replaceable', () => {
    const mounted: string[] = [];
    const surface: LessonSurfaceAdapter = {
      id: 'test-surface',
      framework: 'vanilla',
      mount(_container, view) {
        mounted.push(`lesson:${view.lessonId}`);
        return { update: () => undefined, destroy: () => mounted.push('lesson:destroy') };
      }
    };
    const interaction: TeachingInteractionAdapter = {
      id: 'test-choice',
      supports: (task) => task.type === 'choose',
      mount(_container, props) {
        mounted.push(`task:${props.task.type}`);
        return { update: () => undefined, destroy: () => mounted.push('task:destroy') };
      }
    };
    const scene: SceneRendererAdapter = {
      id: 'test-scene',
      dimension: 2,
      mount(_container, view) {
        mounted.push(`scene:${view.sceneId}`);
        return { update: () => undefined, destroy: () => mounted.push('scene:destroy') };
      }
    };

    const context = { theme, reducedMotion: true, locale: 'zh-CN' };
    const view = { lessonId: 1 } as LessonSessionView;
    const surfaceHandle = surface.mount(null, view, {
      submit: () => undefined,
      advance: () => undefined,
      skip: () => undefined,
      retry: () => undefined,
      pause: () => undefined
    }, context);
    surfaceHandle.destroy();

    const interactionHandle = interaction.mount(null, {
      task: {
        id: 't',
        type: 'choose',
        prompt: 'p',
        evidence: 'recognition',
        gate: false,
        numeric: false
      },
      feedback: null,
      actions: { submit: () => undefined },
      context
    });
    interactionHandle.destroy();

    const sceneHandle = scene.mount(null, {
      sceneId: 'warung',
      title: 'Warung',
      titleZh: '小卖部',
      vendor: { name: 'Bu', idn: 'Bu', zh: '女士' },
      objects: [],
      task: null,
      step: null,
      phase: 'open',
      completed: false,
      feedback: null
    }, {
      submit: () => undefined,
      advance: () => undefined,
      retry: () => undefined,
      pause: () => undefined
    }, context);
    sceneHandle.destroy();

    expect(mounted).toEqual([
      'lesson:1',
      'lesson:destroy',
      'task:choose',
      'task:destroy',
      'scene:warung',
      'scene:destroy'
    ]);
    expect([surface.id, interaction.id, scene.id]).toEqual(['test-surface', 'test-choice', 'test-scene']);
    expect(scene.dimension).toBe(2);
  });

  it('turns motion down without changing the original cue list', () => {
    const cues: MotionCue[] = [
      { target: 'card', effect: 'shake', durationMs: 320, delayMs: 20 },
      { target: 'badge', effect: 'fade', durationMs: 500 }
    ];
    const reduced = applyMotionPreferences(cues, true);
    expect(reduced[0]?.effect).toBe('fade');
    expect(reduced[0]?.durationMs).toBe(120);
    expect(reduced[0]?.delayMs).toBe(0);
    expect(reduced[1]?.durationMs).toBe(120);
    expect(cues[0]?.effect).toBe('shake');
    expect(applyMotionPreferences(cues, false)[0]?.effect).toBe('shake');
  });
});
