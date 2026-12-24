import {
  flattenListeningCues,
  listeningCueAudioSrc,
  listeningItemAudioSrc,
  parseListeningCourseSpec,
  type ListeningCourse,
  type ListeningCourseSpec,
  type ListeningEpisode,
  type ListeningEpisodeSpec
} from '@lifeos/learning';
import courseSpec from '../content/listening/course.json' with { type: 'json' };

function buildEpisode(episode: ListeningEpisodeSpec): ListeningEpisode {
  const sections = episode.sections.map((section) => ({
    ...section,
    cues: section.cues.map((cue) => ({
      ...cue,
      audioSrc: listeningCueAudioSrc(episode.id, cue.id)
    }))
  }));
  const built: ListeningEpisode = {
    ...episode,
    sections,
    cueCount: 0
  };
  built.cueCount = flattenListeningCues(built).length;
  return built;
}

function buildCourse(spec: ListeningCourseSpec): ListeningCourse {
  return {
    ...spec,
    coreItems: spec.coreItems.map((item) => ({
      ...item,
      audioSrc: listeningItemAudioSrc(item.id)
    })),
    episodes: spec.episodes.map(buildEpisode)
  };
}

/**
 * Authored listening content is separate from the runtime. The audio src is
 * derived from stable episode/cue ids so a voice provider can be swapped
 * without touching lesson state.
 */
export const INDONESIAN_LISTENING_SPEC = parseListeningCourseSpec(courseSpec);
export const INDONESIAN_LISTENING_COURSE = buildCourse(INDONESIAN_LISTENING_SPEC);
export const INDONESIAN_LISTENING_VERSION = INDONESIAN_LISTENING_COURSE.version;

export function getListeningEpisode(
  course: ListeningCourse,
  episodeId: string
): ListeningEpisode | undefined {
  return course.episodes.find((episode) => episode.id === episodeId);
}

export function listeningEpisodeIds(course: ListeningCourse): string[] {
  return course.episodes.map((episode) => episode.id);
}
