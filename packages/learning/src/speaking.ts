import { z } from 'zod';
import {
  listeningVoiceSchema,
  type ListeningCue,
  type ListeningCueView,
  type ListeningView
} from './listening.js';

/**
 * Optional speaking path. It comes after listening comprehension and before
 * (or alongside) literacy. There is no scoring, recording, or required answer:
 * the learner hears a prompt/model and uses the pause to speak.
 */
export const speakingItemKindSchema = z.enum(['shadow', 'respond', 'free']);
export type SpeakingItemKind = z.infer<typeof speakingItemKindSchema>;

const speakingInlinePromptSchema = z
  .strictObject({
    lang: z.enum(['id', 'zh']),
    text: z.string().min(1),
    zh: z.string().optional(),
    voice: listeningVoiceSchema
  })
  .superRefine((prompt, ctx) => {
    if (prompt.lang === 'zh' && !prompt.voice.startsWith('zh-')) {
      ctx.addIssue({ code: 'custom', path: ['voice'], message: 'Chinese prompts need a zh voice' });
    }
    if (prompt.lang === 'id' && prompt.voice.startsWith('zh-')) {
      ctx.addIssue({ code: 'custom', path: ['voice'], message: 'Indonesian prompts need an Indonesian voice' });
    }
  });
export type SpeakingInlinePrompt = z.infer<typeof speakingInlinePromptSchema>;

const speakingItemSpecSchema = z
  .strictObject({
    id: z.string().min(1),
    kind: speakingItemKindSchema,
    episodeId: z.string().min(1),
    promptCueId: z.string().min(1).optional(),
    modelCueId: z.string().min(1),
    prompt: speakingInlinePromptSchema.optional(),
    promptPauseAfterMs: z.number().int().min(0).max(30_000).optional(),
    modelPauseAfterMs: z.number().int().min(0).max(30_000).optional(),
    modelRepeat: z.number().int().min(1).max(4).optional()
  })
  .superRefine((item, ctx) => {
    if (item.kind === 'shadow' && (item.promptCueId || item.prompt)) {
      ctx.addIssue({ code: 'custom', path: ['kind'], message: 'shadow items have only a model' });
    }
    if (item.kind === 'respond' && (!item.promptCueId || item.prompt)) {
      ctx.addIssue({ code: 'custom', path: ['promptCueId'], message: 'respond items need a prompt cue' });
    }
    if (item.kind === 'free' && (!item.prompt || item.promptCueId)) {
      ctx.addIssue({ code: 'custom', path: ['prompt'], message: 'free items need an inline prompt' });
    }
    if (item.kind !== 'free' && item.prompt) {
      ctx.addIssue({ code: 'custom', path: ['prompt'], message: 'only free items take an inline prompt' });
    }
  });
export type SpeakingItemSpec = z.infer<typeof speakingItemSpecSchema>;

const speakingEpisodeSpecSchema = z.strictObject({
  id: z.string().min(1),
  number: z.number().int().positive(),
  title: z.string().min(1),
  titleZh: z.string().min(1),
  aim: z.string().min(1),
  sourceEpisodeIds: z.array(z.string().min(1)).min(1),
  items: z.array(speakingItemSpecSchema).min(1),
  optional: z.boolean().optional()
});
export type SpeakingEpisodeSpec = z.infer<typeof speakingEpisodeSpecSchema>;

export const speakingCourseSpecSchema = z
  .strictObject({
    id: z.string().min(1),
    language: z.string().min(1),
    version: z.string().min(1),
    schemaVersion: z.number().int().positive(),
    episodes: z.array(speakingEpisodeSpecSchema).min(1)
  })
  .superRefine((course, ctx) => {
    const numbers = new Set<number>();
    for (const episode of course.episodes) {
      if (!episode.id.startsWith('speak-')) {
        ctx.addIssue({ code: 'custom', path: ['episodes'], message: 'speaking episode ids start with speak-' });
      }
      if (numbers.has(episode.number)) {
        ctx.addIssue({ code: 'custom', path: ['episodes'], message: `duplicate episode number ${episode.number}` });
      }
      numbers.add(episode.number);
      const itemIds = new Set<string>();
      for (const item of episode.items) {
        if (itemIds.has(item.id)) {
          ctx.addIssue({ code: 'custom', path: ['items'], message: `duplicate item ${item.id}` });
        }
        itemIds.add(item.id);
      }
    }
  });
export type SpeakingCourseSpec = z.infer<typeof speakingCourseSpecSchema>;

/** A single playable prompt or model, built from the listening course. */
export interface SpeakingStep extends ListeningCue {
  itemId: string;
  itemKind: SpeakingItemKind;
  step: 'prompt' | 'model';
}

export interface SpeakingEpisode extends Omit<SpeakingEpisodeSpec, 'items'> {
  items: SpeakingItemSpec[];
  steps: SpeakingStep[];
  cueCount: number;
}

export interface SpeakingCourse extends Omit<SpeakingCourseSpec, 'episodes'> {
  episodes: SpeakingEpisode[];
}

export interface SpeakingStepView extends ListeningCueView {
  itemId: string;
  itemKind: SpeakingItemKind;
  step: 'prompt' | 'model';
}

export interface SpeakingView extends ListeningView {
  cue: SpeakingStepView | null;
}

export function parseSpeakingCourseSpec(input: unknown): SpeakingCourseSpec {
  return speakingCourseSpecSchema.parse(input);
}

export function speakingPromptAudioSrc(episodeId: string, itemId: string): string {
  return `audio/speaking/${episodeId}/${itemId}-prompt.mp3`;
}

export function flattenSpeakingSteps(episode: SpeakingEpisode): SpeakingStepView[] {
  return episode.steps.map((step, index) => ({
    ...step,
    index,
    total: episode.cueCount,
    sectionId: 'speaking',
    sectionTitle: 'Speaking',
    sectionTitleZh: '开口'
  }));
}
