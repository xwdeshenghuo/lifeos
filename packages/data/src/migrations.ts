import type { DataRecord, PartitionMigration } from '@lifeos/kernel';

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

/**
 * Applies partition migrations one version at a time. Migrations are isolated from
 * UI and from the storage engine, so historical personal data can be upgraded later.
 */
export class MigrationRunner {
  constructor(private readonly migrations: readonly PartitionMigration[]) {
    const seen = new Set<string>();
    for (const migration of migrations) {
      const key = `${migration.partition}@${migration.fromVersion}`;
      if (seen.has(key)) throw new MigrationError(`Duplicate migration: ${key}`);
      seen.add(key);
      if (migration.toVersion <= migration.fromVersion) {
        throw new MigrationError(
          `Migration ${key} must move forward (${migration.fromVersion} -> ${migration.toVersion})`
        );
      }
    }
  }

  async migrate(
    partition: string,
    targetVersion: number,
    records: DataRecord[]
  ): Promise<DataRecord[]> {
    const groups = new Map<number, DataRecord[]>();
    for (const record of records) {
      const group = groups.get(record.schemaVersion) ?? [];
      group.push(record);
      groups.set(record.schemaVersion, group);
    }

    const result: DataRecord[] = [];
    for (const [startVersion, group] of groups) {
      result.push(...(await this.migrateGroup(partition, targetVersion, startVersion, group)));
    }
    return result;
  }

  private async migrateGroup(
    partition: string,
    targetVersion: number,
    startVersion: number,
    records: DataRecord[]
  ): Promise<DataRecord[]> {
    if (startVersion > targetVersion) {
      throw new MigrationError(
        `Partition ${partition} is at schema v${startVersion}, newer than this app's v${targetVersion}. Refusing to downgrade.`
      );
    }

    let version = startVersion;
    let current = records;
    while (version < targetVersion) {
      const step = this.migrations.find(
        (migration) => migration.partition === partition && migration.fromVersion === version
      );
      if (!step) {
        throw new MigrationError(
          `No migration path for partition ${partition} from v${version} to v${targetVersion}`
        );
      }
      const migrated = await step.migrate(current);
      current = migrated.map((record) => ({
        ...record,
        partition,
        schemaVersion: step.toVersion
      }));
      version = step.toVersion;
    }
    return current;
  }
}
