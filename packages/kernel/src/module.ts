import type { PartitionDescriptor, PartitionMigration } from './records.js';
import type { PlanCandidate, ModulePlanContext } from './plan.js';
import type { ActivityProvider } from './session.js';

export interface ModuleManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  /** Data partitions owned by this module. */
  partitions?: PartitionDescriptor[];
}

/**
 * The narrow contract a Life OS feature module exposes to the kernel.
 * A module may contribute planning candidates, resumable activities and data migrations.
 * It does not import UI code and it does not own the user's profile.
 */
export interface LifeOsModule {
  manifest: ModuleManifest;
  plan?(context: ModulePlanContext): Promise<PlanCandidate[]>;
  activities?: ActivityProvider[];
  migrations?: PartitionMigration[];
}

export class ModuleRegistry {
  private readonly modules = new Map<string, LifeOsModule>();
  private readonly partitionIds = new Set<string>();

  register(module: LifeOsModule): void {
    const id = module.manifest.id;
    if (!id) throw new Error('Module manifest id is required');
    if (this.modules.has(id)) throw new Error(`Module already registered: ${id}`);

    for (const partition of module.manifest.partitions ?? []) {
      if (this.partitionIds.has(partition.id)) {
        throw new Error(`Partition already registered: ${partition.id}`);
      }
      this.partitionIds.add(partition.id);
    }

    for (const provider of module.activities ?? []) {
      if (!provider.type) throw new Error(`Activity provider in ${id} lacks a type`);
      const duplicate = (module.activities ?? []).filter((item) => item.type === provider.type);
      if (duplicate.length > 1) {
        throw new Error(`Duplicate activity type in ${id}: ${provider.type}`);
      }
    }

    this.modules.set(id, module);
  }

  get(id: string): LifeOsModule | undefined {
    return this.modules.get(id);
  }

  require(id: string): LifeOsModule {
    const module = this.get(id);
    if (!module) throw new Error(`Module not registered: ${id}`);
    return module;
  }

  list(): LifeOsModule[] {
    return [...this.modules.values()];
  }

  partitions(): PartitionDescriptor[] {
    return this.list().flatMap((module) => module.manifest.partitions ?? []);
  }

  migrations(): PartitionMigration[] {
    return this.list().flatMap((module) => module.migrations ?? []);
  }

  getActivity(moduleId: string, activityType: string): ActivityProvider {
    const module = this.require(moduleId);
    const provider = (module.activities ?? []).find((item) => item.type === activityType);
    if (!provider) throw new Error(`Activity provider not found: ${moduleId}/${activityType}`);
    return provider;
  }
}
