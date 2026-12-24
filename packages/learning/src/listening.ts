import { z } from 'zod';

/**
 * Audio-first course contracts. A listening episode is a sequence of short
 * spoken cues; it never asks the learner to type, choose, or answer. The UI
 * owns playback, the module owns position and resume, and audio files are
 * replaceable static assets.
 */
export const listeningVoiceSchema = z.enum(['female', 'male', 'zh-female', 'zh-male']);
export type ListeningVoice = z.infer<typeof listeningVoiceSchema>;

export const listeningCueKindSchema = z.enum([
  'orient',
  'model',
  'variation',
  'story',
  'prompt',
  'outro'
]);
export type ListeningCueKind = z.infer<typeof listeningCueKindSchema>;

const listeningCueSpecSchema = z
  .strictObject({
    id: z.string().min(1),
    kind: listeningCueKindSchema,
    lang: z.enum(['id', 'zh']),
    text: z.string().min(1),
    zh: z.string().optional(),
    voice: listeningVoiceSchema,
    repeat: z.number().int().min(1).max(8).optional(),
    pauseAfterMs: z.number().int().min(0).max(30_000).optional(),
    speaker: z.string().optional()
  })
  .superRefine((cue, ctx) => {
    if (cue.lang === 'zh' && !cue.voice.startsWith('zh-')) {
      ctx.addIssue({ code: 'custom', path: ['voice'], message: 'Chinese cues need a zh voice' });
    }
    if (cue.lang === 'id' && cue.voice.startsWith('zh-')) {
      ctx.addIssue({ code: 'custom', path: ['voice'], message: 'Indonesian cues need an Indonesian voice' });
    }
  });
export type ListeningCueSpec = z.infer<typeof listeningCueSpecSchema>;

export interface ListeningCue extends ListeningCueSpec {
  /** Relative URL of the static audio file. */
  audioSrc: string;
}

const listeningSectionSpecSchema = z.strictObject({
  id: z.string().min(1),
  title: z.string().min(1),
  titleZh: z.string().min(1),
  cues: z.array(listeningCueSpecSchema).min(1)
});
export type ListeningSectionSpec = z.infer<typeof listeningSectionSpecSchema>;

export interface ListeningSection extends Omit<ListeningSectionSpec, 'cues'> {
  cues: ListeningCue[];
}

const listeningEpisodeSpecSchema = z
  .strictObject({
    id: z.string().min(1),
    number: z.number().int().positive(),
    title: z.string().min(1),
    titleZh: z.string().min(1),
    aim: z.string().min(1),
    sourceLessonId: z.number().int().positive().optional(),
    newItemIds: z.array(z.string().min(1)),
    /** Scene chunks introduced without becoming part of the core spine. */
    sceneItemIds: z.array(z.string().min(1)).optional(),
    coreItemIds: z.array(z.string().min(1)),
    sections: z.array(listeningSectionSpecSchema).min(1),
    optional: z.boolean().optional()
  })
  .superRefine((episode, ctx) => {
    if (episode.newItemIds.length > 4) {
      ctx.addIssue({
        code: 'custom',
        path: ['newItemIds'],
        message: 'an episode may introduce at most four new core items'
      });
    }
    if (!episode.id.startsWith('listen-')) {
      ctx.addIssue({ code: 'custom', path: ['id'], message: 'listening episode ids start with listen-' });
    }
  });
export type ListeningEpisodeSpec = z.infer<typeof listeningEpisodeSpecSchema>;

export interface ListeningEpisode extends Omit<ListeningEpisodeSpec, 'sections'> {
  sections: ListeningSection[];
  cueCount: number;
}

const listeningCoreItemSpecSchema = z.strictObject({
  id: z.string().min(1),
  idn: z.string().min(1),
  zh: z.string().min(1),
  note: z.string().optional()
});
export type ListeningCoreItemSpec = z.infer<typeof listeningCoreItemSpecSchema>;

export interface ListeningCoreItem extends ListeningCoreItemSpec {
  audioSrc: string;
}

export const listeningCourseSpecSchema = z
  .strictObject({
    id: z.string().min(1),
    language: z.string().min(1),
    version: z.string().min(1),
    schemaVersion: z.number().int().positive(),
    coreItems: z.array(listeningCoreItemSpecSchema).min(1),
    episodes: z.array(listeningEpisodeSpecSchema).min(1)
  })
  .superRefine((course, ctx) => {
    const numbers = new Set<number>();
    for (const episode of course.episodes) {
      if (numbers.has(episode.number)) {
        ctx.addIssue({ code: 'custom', path: ['episodes'], message: `duplicate episode number ${episode.number}` });
      }
      numbers.add(episode.number);
    }
  });
export type ListeningCourseSpec = z.infer<typeof listeningCourseSpecSchema>;

export interface ListeningCourse extends Omit<ListeningCourseSpec, 'coreItems' | 'episodes'> {
  coreItems: ListeningCoreItem[];
  episodes: ListeningEpisode[];
}

export interface ListeningCueView extends ListeningCue {
  index: number;
  total: number;
  sectionId: string;
  sectionTitle: string;
  sectionTitleZh: string;
}

export interface ListeningView {
  episodeId: string;
  title: string;
  titleZh: string;
  aim: string;
  episodeIndex: number;
  episodeTotal: number;
  optional: boolean;
  newItemIds: string[];
  coreItemIds: string[];
  cue: ListeningCueView | null;
  completed: boolean;
  /** Cues already played in this episode, counting from zero. */
  playedCues: number;
  cueTotal: number;
}

export function listeningCueAudioSrc(episodeId: string, cueId: string): string {
  return `audio/listening/${episodeId}/${cueId}.mp3`;
}

export function listeningItemAudioSrc(itemId: string): string {
  return `audio/listening/core/${itemId}.mp3`;
}

export function parseListeningCourseSpec(input: unknown): ListeningCourseSpec {
  return listeningCourseSpecSchema.parse(input);
}

export function flattenListeningCues(episode: ListeningEpisode): ListeningCueView[] {
  const flattened: ListeningCueView[] = [];
  for (const section of episode.sections) {
    for (const cue of section.cues) {
      flattened.push({
        ...cue,
        index: flattened.length,
        total: episode.cueCount,
        sectionId: section.id,
        sectionTitle: section.title,
        sectionTitleZh: section.titleZh
      });
    }
  }
  return flattened;
}

export function listeningCueText(episode: ListeningEpisode, cueIndex: number): ListeningCueView | null {
  const cues = flattenListeningCues(episode);
  return cues[cueIndex] ?? null;
}
