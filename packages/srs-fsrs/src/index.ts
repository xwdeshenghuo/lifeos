import { DefaultScheduler, Rating } from 'ts-fsrs';
import type { JsonValue } from '@lifeos/kernel';
import type { ReviewGrade, SrsAlgorithm, SrsReviewInput, SrsReviewResult } from '@lifeos/learning';

export type FsrsVersion = 'FSRS-6' | 'FSRS-7';

export interface FsrsAdapterOptions {
  version?: FsrsVersion;
  desiredRetention?: number;
  enableFuzz?: boolean;
  /**
   * FSRS-6 defaults to disabled short-term steps for this project: a lesson-level
   * Good answer schedules the next review in days, not ten minutes later.
   */
  enableShortTerm?: boolean;
}

const DATE_TAG = '$lifeos_date';

function encode(value: unknown): JsonValue {
  if (value instanceof Date) return { [DATE_TAG]: value.toISOString() };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, encode(item)])
    );
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new Error('FSRS state contains a non-finite number');
  }
  return value as JsonValue;
}

function decode(value: JsonValue): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === DATE_TAG) {
      return new Date(String(value[DATE_TAG]));
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, decode(item)])
    );
  }
  return value;
}

const RATING: Record<ReviewGrade, Rating> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy
};

/**
 * FSRS adapter behind the opaque SrsAlgorithm port.
 * The entire card is serialized (with tagged dates), including FSRS-7's
 * stabilityFast when that model is selected. Canonical evidence remains outside.
 */
export class FsrsAdapter implements SrsAlgorithm {
  readonly id = 'fsrs';

  private constructor(
    private readonly scheduler: any,
    readonly version: string,
    readonly modelVersion: FsrsVersion
  ) {}

  static async create(options: FsrsAdapterOptions = {}): Promise<FsrsAdapter> {
    const modelVersion = options.version ?? 'FSRS-6';
    const scheduler = await DefaultScheduler({
      version: modelVersion,
      enableFuzz: options.enableFuzz ?? false,
      desiredRetention: options.desiredRetention ?? 0.9,
      enableShortTerm: options.enableShortTerm ?? false
    });
    return new FsrsAdapter(scheduler, modelVersion.toLowerCase(), modelVersion);
  }

  async createState(input: { now: string }): Promise<JsonValue> {
    const card = this.scheduler.newCard({ now: new Date(input.now) });
    return encode(card);
  }

  async review(input: SrsReviewInput): Promise<SrsReviewResult> {
    const card = decode(input.state);
    const result = this.scheduler.review({
      card,
      now: new Date(input.now),
      grade: RATING[input.grade]
    });
    const next = result.card as {
      dueAt: Date;
      scheduledDays: number;
      stability?: number;
    };
    return {
      state: encode(result.card),
      dueAt: next.dueAt.toISOString(),
      intervalDays: next.scheduledDays,
      stability: next.stability
    };
  }
}
