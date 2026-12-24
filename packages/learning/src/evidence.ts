import type { EvidenceKind } from './content.js';

export type ReviewGrade = 'again' | 'hard' | 'good' | 'easy';

export type EvidenceOutcome = 'correct' | 'incorrect';

export type EvidenceSource = 'lesson' | 'review' | 'scene';

/**
 * Canonical learning evidence. It is intentionally free of FSRS fields:
 * the scheduling algorithm is a replaceable adapter, while this history stays.
 */
export interface EvidenceRecord {
  id: string;
  itemIds: string[];
  skill: EvidenceKind;
  outcome: EvidenceOutcome;
  grade: ReviewGrade;
  at: string;
  source: EvidenceSource;
  sourceId?: string;
  lessonId?: number;
  taskId?: string;
  latencyMs?: number;
  hintUsed?: boolean;
  attempt?: number;
  contentVersion?: string;
}

export type EvidenceDraft = Omit<EvidenceRecord, 'id'>;

export interface AttemptSignals {
  correct: boolean;
  attempts?: number;
  hintUsed?: boolean;
  fast?: boolean;
}

export function gradeFromAttempt(signals: AttemptSignals): ReviewGrade {
  if (!signals.correct) return 'again';
  if (signals.hintUsed || (signals.attempts ?? 1) > 1) return 'hard';
  if (signals.fast) return 'easy';
  return 'good';
}
