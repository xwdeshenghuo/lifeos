export interface IdFactory {
  /** Create a globally unique, opaque id. Prefixes are a readability aid, not a data contract. */
  create(prefix?: string): string;
}

export const systemIds: IdFactory = {
  create(prefix?: string): string {
    const uuid = globalThis.crypto?.randomUUID?.();
    const id = uuid ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    return prefix ? `${prefix}_${id}` : id;
  }
};

export function sequenceIds(prefix = 'id'): IdFactory {
  let next = 1;
  return {
    create(label = prefix): string {
      return `${label}_${next++}`;
    }
  };
}
