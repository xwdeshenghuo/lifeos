import type { JsonValue } from './json.js';
import type { IdFactory } from './ids.js';
import type { ModuleRegistry } from './module.js';
import type { Clock } from './time.js';
import {
  CORE_PARTITION_SESSIONS,
  PartitionStore,
  type DocumentStore
} from './records.js';

export type ActivityStatus = 'active' | 'completed';

export interface ActivityContext {
  now: string;
  ids: IdFactory;
}

export interface ActivityTransition {
  state: JsonValue;
  status?: ActivityStatus;
}

/**
 * A provider owns the domain state machine for one activity type.
 * It is deliberately independent of React, animation, or rendering.
 */
export interface ActivityProvider {
  readonly type: string;
  readonly version: string;
  start(input: JsonValue, context: ActivityContext): Promise<ActivityTransition>;
  dispatch(state: JsonValue, action: JsonValue, context: ActivityContext): Promise<ActivityTransition>;
}

export interface ActivitySnapshot {
  id: string;
  moduleId: string;
  activityType: string;
  providerVersion: string;
  status: ActivityStatus;
  data: JsonValue;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

interface StoredSession {
  moduleId: string;
  activityType: string;
  providerVersion: string;
  status: ActivityStatus;
  data: JsonValue;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export class SessionNotFoundError extends Error {
  constructor(public readonly sessionId: string) {
    super(`Session not found: ${sessionId}`);
    this.name = 'SessionNotFoundError';
  }
}

export class ActivityAlreadyCompletedError extends Error {
  constructor(public readonly sessionId: string) {
    super(`Activity is already completed: ${sessionId}`);
    this.name = 'ActivityAlreadyCompletedError';
  }
}

/**
 * Generic resumable activity lifecycle. A paused or interrupted session is simply
 * an active snapshot. Nothing here counts missed days or creates a backlog.
 */
export class ActivitySessionService {
  private readonly sessions: PartitionStore<StoredSession>;

  constructor(
    private readonly modules: ModuleRegistry,
    store: DocumentStore,
    private readonly clock: Clock,
    private readonly ids: IdFactory
  ) {
    this.sessions = new PartitionStore<StoredSession>(store, CORE_PARTITION_SESSIONS, 1, clock);
  }

  async start(input: {
    moduleId: string;
    activityType: string;
    input?: JsonValue;
  }): Promise<ActivitySnapshot> {
    const provider = this.modules.getActivity(input.moduleId, input.activityType);
    const now = this.clock.now();
    const transition = await provider.start(input.input ?? null, { now, ids: this.ids });
    const id = this.ids.create('session');
    const stored: StoredSession = {
      moduleId: input.moduleId,
      activityType: provider.type,
      providerVersion: provider.version,
      status: transition.status ?? 'active',
      data: transition.state,
      createdAt: now,
      updatedAt: now,
      completedAt: transition.status === 'completed' ? now : null
    };
    await this.sessions.put(id, stored);
    return this.toSnapshot(id, stored);
  }

  async resume(sessionId: string): Promise<ActivitySnapshot> {
    return this.toSnapshot(sessionId, await this.loadStored(sessionId));
  }

  async dispatch(sessionId: string, action: JsonValue): Promise<ActivitySnapshot> {
    const stored = await this.loadStored(sessionId);
    if (stored.status === 'completed') {
      throw new ActivityAlreadyCompletedError(sessionId);
    }
    const provider = this.modules.getActivity(stored.moduleId, stored.activityType);
    const now = this.clock.now();
    const transition = await provider.dispatch(stored.data, action, { now, ids: this.ids });
    const next: StoredSession = {
      ...stored,
      status: transition.status ?? stored.status,
      data: transition.state,
      updatedAt: now,
      completedAt: transition.status === 'completed' ? now : stored.completedAt
    };
    await this.sessions.put(sessionId, next);
    return this.toSnapshot(sessionId, next);
  }

  async discard(sessionId: string): Promise<void> {
    await this.sessions.delete(sessionId);
  }

  async listActive(moduleId?: string): Promise<ActivitySnapshot[]> {
    const records = await this.sessions.list();
    return records
      .map((record) => this.toSnapshot(record.id, record.data))
      .filter((session) => session.status === 'active' && (!moduleId || session.moduleId === moduleId));
  }

  async listAll(): Promise<ActivitySnapshot[]> {
    const records = await this.sessions.list();
    return records.map((record) => this.toSnapshot(record.id, record.data));
  }

  private async loadStored(sessionId: string): Promise<StoredSession> {
    const record = await this.sessions.get(sessionId);
    if (!record) throw new SessionNotFoundError(sessionId);
    return record.data;
  }

  private toSnapshot(id: string, stored: StoredSession): ActivitySnapshot {
    return { id, ...stored };
  }
}
