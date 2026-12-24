import type { JsonValue } from '@lifeos/kernel';
import type { ReviewGrade } from './evidence.js';

export interface SrsReviewInput {
  state: JsonValue;
  grade: ReviewGrade;
  now: string;
}

export interface SrsReviewResult {
  state: JsonValue;
  dueAt: string;
  intervalDays: number;
  stability?: number;
}

/**
 * Replaceable spaced-repetition algorithm port.
 * The serialized state is opaque to the learning domain; `algorithmId` and
 * `algorithmVersion` are stored next to it so a future scheduler can coexist
 * with or replace FSRS without losing evidence history.
 */
export interface SrsAlgorithm {
  readonly id: string;
  readonly version: string;
  createState(input: { now: string }): Promise<JsonValue>;
  review(input: SrsReviewInput): Promise<SrsReviewResult>;
  retrievability?(input: { state: JsonValue; now: string }): Promise<number>;
}

export interface MemoryRecord {
  itemId: string;
  algorithmId: string;
  algorithmVersion: string;
  state: JsonValue;
  dueAt: string;
  stability: number | null;
  lastReviewedAt: string | null;
  reviewCount: number;
  lapses: number;
  createdAt: string;
  updatedAt: string;
}
