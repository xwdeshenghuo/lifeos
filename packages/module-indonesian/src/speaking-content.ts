import {
  parseSpeakingCourseSpec,
  speakingPromptAudioSrc,
  type ListeningCue,
  type SpeakingCourse,
  type SpeakingEpisode,
  type SpeakingStep
} from '@lifeos/learning';
import courseSpec from '../content/speaking/course.json' with { type: 'json' };
import { INDONESIAN_LISTENING_COURSE } from './listening-content.js';

const spec = parseSpeakingCourseSpec(courseSpec);

const listeningCues = new Map<string, ListeningCue>();
for (const episode of INDONESIAN_LISTENING_COURSE.episodes) {
  for (const section of episode.sections) {
    for (const cue of section.cues) {
      listeningCues.set(`${episode.id}/${cue.id}`, cue);
    }
  }
}

function sourceCue(episodeId: string, cueId: string): ListeningCue {
  const cue = listeningCues.get(`${episodeId}/${cueId}`);
  if (!cue) throw new Error(`Speaking source cue not found: ${episodeId}/${cueId}`);
  return cue;
}

function buildEpisode(episodeSpec: (typeof spec.episodes)[number]): SpeakingEpisode {
  const steps: SpeakingStep[] = [];
  for (const item of episodeSpec.items) {
    const model = sourceCue(item.episodeId, item.modelCueId);
    if (item.kind !== 'shadow') {
      if (item.kind === 'respond') {
        const prompt = sourceCue(item.episodeId, item.promptCueId!);
        steps.push({
          ...prompt,
          id: `${item.id}-p`,
          kind: 'prompt',
          audioSrc: prompt.audioSrc,
          repeat: 1,
          pauseAfterMs: item.promptPauseAfterMs ?? 4000,
          itemId: item.id,
          itemKind: item.kind,
          step: 'prompt'
        });
      } else {
        const prompt = item.prompt!;
        steps.push({
          id: `${item.id}-p`,
          kind: 'prompt',
          lang: prompt.lang,
          text: prompt.text,
          zh: prompt.zh,
          voice: prompt.voice,
          audioSrc: speakingPromptAudioSrc(episodeSpec.id, item.id),
          repeat: 1,
          pauseAfterMs: item.promptPauseAfterMs ?? 9000,
          itemId: item.id,
          itemKind: item.kind,
          step: 'prompt'
        });
      }
    }
    steps.push({
      ...model,
      id: `${item.id}-m`,
      kind: 'model',
      audioSrc: model.audioSrc,
      repeat: item.modelRepeat ?? 1,
      pauseAfterMs: item.modelPauseAfterMs ?? 2500,
      itemId: item.id,
      itemKind: item.kind,
      step: 'model'
    });
  }
  return {
    ...episodeSpec,
    items: [...episodeSpec.items],
    steps,
    cueCount: steps.length
  };
}

export const INDONESIAN_SPEAKING_COURSE: SpeakingCourse = {
  id: spec.id,
  language: spec.language,
  version: spec.version,
  schemaVersion: spec.schemaVersion,
  episodes: spec.episodes.map(buildEpisode)
};

export const INDONESIAN_SPEAKING_VERSION = spec.version;
