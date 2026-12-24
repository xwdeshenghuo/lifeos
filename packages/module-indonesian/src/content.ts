import { parseCoursePack, type CoursePack } from '@lifeos/learning';
import lesson01 from '../content/lessons/01.json' with { type: 'json' };
import lesson02 from '../content/lessons/02.json' with { type: 'json' };
import lesson03 from '../content/lessons/03.json' with { type: 'json' };
import lesson04 from '../content/lessons/04.json' with { type: 'json' };
import lesson05 from '../content/lessons/05.json' with { type: 'json' };
import lesson06 from '../content/lessons/06.json' with { type: 'json' };
import lesson07 from '../content/lessons/07.json' with { type: 'json' };
import lesson08 from '../content/lessons/08.json' with { type: 'json' };
import lesson09 from '../content/lessons/09.json' with { type: 'json' };
import lesson10 from '../content/lessons/10.json' with { type: 'json' };

/**
 * Authored content is versioned separately from the runtime. Future lessons can be
 * added as data without changing the lesson engine or historical evidence.
 */
export const INDONESIAN_COURSE_PACK: CoursePack = parseCoursePack({
  id: 'id-foundations',
  language: 'id',
  version: '0.2.0',
  schemaVersion: 1,
  lessons: [lesson01, lesson02, lesson03, lesson04, lesson05, lesson06, lesson07, lesson08, lesson09, lesson10]
});

export const INDONESIAN_COURSE_ID = INDONESIAN_COURSE_PACK.id;
export const INDONESIAN_CONTENT_VERSION = INDONESIAN_COURSE_PACK.version;
