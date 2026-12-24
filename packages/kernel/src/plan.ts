import type { JsonValue } from './json.js';
import type { ActivitySnapshot, ActivitySessionService } from './session.js';
import type { ModuleRegistry } from './module.js';
import type { Clock } from './time.js';

export type EnergyLevel = 'low' | 'medium' | 'high';

export type PlanKind = 'resume' | 'listen' | 'speak' | 'review' | 'lesson' | 'scene' | 'other';

export interface PlanCandidate {
  id: string;
  moduleId: string;
  title: string;
  reason: string;
  kind: PlanKind;
  /** 1 = smallest possible step, 5 = a substantial session. */
  effort: 1 | 2 | 3 | 4 | 5;
  minutes: number;
  /** Higher first. Defaults to 50. */
  priority?: number;
  /** Present when this candidate resumes an existing active session. */
  sessionId?: string;
  activityType?: string;
  input?: JsonValue;
}

export interface ModulePlanContext {
  now: string;
  energy: EnergyLevel;
  availableMinutes?: number;
  activeSessions: ActivitySnapshot[];
}

export interface PlanRequest {
  energy: EnergyLevel;
  availableMinutes?: number;
  /** Optional override for deterministic tests. */
  now?: string;
}

export interface PlanResult {
  primary: PlanCandidate | null;
  alternatives: PlanCandidate[];
  message: string;
  warnings: string[];
}

const ENERGY_EFFORT_CAP: Record<EnergyLevel, number> = {
  low: 2,
  medium: 3,
  high: 5
};

export class NextStepPlanner {
  constructor(
    private readonly modules: ModuleRegistry,
    private readonly sessions: ActivitySessionService,
    private readonly clock: Clock
  ) {}

  /**
   * Planning is pure with respect to personal data: it never persists a to-do list,
   * and a missed plan is never carried forward as "debt". A later call simply
   * recomputes the single most useful next step from the current state.
   */
  async plan(request: PlanRequest): Promise<PlanResult> {
    const now = request.now ?? this.clock.now();
    const activeSessions = await this.sessions.listActive();
    const context: ModulePlanContext = {
      now,
      energy: request.energy,
      availableMinutes: request.availableMinutes,
      activeSessions
    };

    const warnings: string[] = [];
    const candidates: PlanCandidate[] = [];
    for (const module of this.modules.list()) {
      if (!module.plan) continue;
      try {
        candidates.push(...(await module.plan(context)));
      } catch (error) {
        warnings.push(`${module.manifest.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    const effortCap = ENERGY_EFFORT_CAP[request.energy];
    const filtered = candidates.filter((candidate) => {
      if (candidate.effort > effortCap) return false;
      if (request.availableMinutes !== undefined && candidate.minutes > request.availableMinutes) return false;
      return true;
    });

    filtered.sort((a, b) => {
      const priority = (b.priority ?? 50) - (a.priority ?? 50);
      if (priority !== 0) return priority;
      if (a.effort !== b.effort) return a.effort - b.effort;
      if (a.minutes !== b.minutes) return a.minutes - b.minutes;
      return a.id.localeCompare(b.id);
    });

    const primary = filtered[0] ?? null;
    return {
      primary,
      alternatives: filtered.slice(1, 3),
      message: primary
        ? '只做眼前这一小步就够。'
        : '现在没有必须完成的事。休息也不是落后。',
      warnings
    };
  }
}
