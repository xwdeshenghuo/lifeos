export interface Clock {
  /** ISO-8601 timestamp. */
  now(): string;
}

export const systemClock: Clock = {
  now: () => new Date().toISOString()
};

export function fixedClock(iso: string): Clock {
  return { now: () => iso };
}

export function mutableClock(iso: string): Clock & { set(next: string): void } {
  let current = iso;
  return {
    now: () => current,
    set: (next: string) => {
      current = next;
    }
  };
}
