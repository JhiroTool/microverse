import { getDatabase } from '@/database/client';
import { clearTemporaryArchives, temporaryArchiveBytes } from './archiveFileService';
import { clearStagedPhotos } from './photographyService';

export interface StorageUsage {
  databaseBytes: number;
  worldCount: number;
  manualSnapshotCount: number;
  snapshotBytes: number;
  temporaryBytes: number;
  analyticsSampleCount: number;
  analyticsEstimatedBytes: number;
}

async function scalar(sql: string): Promise<number> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ value: number | null }>(sql);
  return typeof row?.value === 'number' && Number.isFinite(row.value) ? row.value : 0;
}

export async function readStorageUsage(): Promise<StorageUsage> {
  const database = await getDatabase();
  const pageCount = await database.getFirstAsync<{ page_count: number }>('PRAGMA page_count;');
  const pageSize = await database.getFirstAsync<{ page_size: number }>('PRAGMA page_size;');
  const worldCount = await scalar('SELECT COUNT(*) AS value FROM worlds;');
  const manualSnapshotCount = await scalar(
    `SELECT COUNT(*) AS value FROM world_snapshots
     WHERE snapshot_type != 'recovery';`,
  );
  const snapshotBytes = await scalar(
    'SELECT COALESCE(SUM(byte_size), 0) AS value FROM world_snapshots;',
  );
  const temporaryBytes = await temporaryArchiveBytes();
  const analyticsSampleCount = await scalar(
    'SELECT COUNT(*) AS value FROM analytics_samples;',
  );
  const analyticsSpeciesRows = await scalar(
    'SELECT COUNT(*) AS value FROM species_metric_samples;',
  );
  const analyticsEvents = await scalar('SELECT COUNT(*) AS value FROM analytics_events;');
  const analyticsDailyBytes = await scalar(
    `SELECT COALESCE(SUM(LENGTH(metrics_json) + LENGTH(ranges_json) + LENGTH(species_json)), 0)
     AS value FROM analytics_daily;`,
  );
  return {
    databaseBytes: (pageCount?.page_count ?? 0) * (pageSize?.page_size ?? 0),
    worldCount,
    manualSnapshotCount,
    snapshotBytes,
    temporaryBytes,
    analyticsSampleCount,
    analyticsEstimatedBytes:
      (analyticsSampleCount + analyticsSpeciesRows) * 260 +
      analyticsEvents * 140 +
      analyticsDailyBytes,
  };
}

export async function clearObservationStorage(): Promise<number> {
  const before = await scalar('SELECT COUNT(*) AS value FROM history_segments;');
  const database = await getDatabase();
  await database.runAsync('DELETE FROM history_segments;');
  return before;
}

export async function clearTemporaryStorage(): Promise<number> {
  const before = await temporaryArchiveBytes();
  await clearTemporaryArchives();
  // Staged photographs are regenerable cache files, never world data.
  const photos = await clearStagedPhotos();
  return before + photos;
}
