import type { LanguageEngine } from './language.js';
import type { Task } from './content.js';

export type TaskResponse =
  | { kind: 'choice'; value: string }
  | { kind: 'text'; value: string }
  | { kind: 'tokens'; value: string[] }
  | { kind: 'number'; value: string };

export interface AnswerEvaluation {
  correct: boolean;
  normalizedResponse: string;
  matchedAnswer: string | null;
}

function rawValue(response: TaskResponse): string {
  return response.kind === 'tokens' ? response.value.join(' ') : response.value;
}

/**
 * Course answers are evaluated against authored accepted answers, never by UI state.
 * Normalization is delegated to the language engine so a new language can replace it.
 */
export function evaluateTask(
  task: Task,
  response: TaskResponse,
  language: LanguageEngine
): AnswerEvaluation {
  const raw = rawValue(response);

  if (task.numeric) {
    const actual = language.normalizeNumeric(raw);
    for (const answer of task.answer) {
      const expected = language.normalizeNumeric(answer);
      if (actual !== null && expected !== null && actual === expected) {
        return { correct: true, normalizedResponse: actual, matchedAnswer: answer };
      }
    }
    return { correct: false, normalizedResponse: actual ?? raw.trim(), matchedAnswer: null };
  }

  const actual = language.normalize(raw);
  for (const answer of task.answer) {
    if (actual === language.normalize(answer)) {
      return { correct: true, normalizedResponse: actual, matchedAnswer: answer };
    }
  }
  return { correct: false, normalizedResponse: actual, matchedAnswer: null };
}
