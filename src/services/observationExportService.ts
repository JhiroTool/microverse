import { shareTextFile } from './archiveFileService';
import { buildObservationExport } from './observatoryService';

/** Builds and shares a local observation report. No network is involved. */
export async function shareObservationReport(input: {
  worldId: string;
  rangeDays: number | 'all';
  format: 'csv' | 'json';
}): Promise<{ fileName: string; uri: string; recordCount: number }> {
  const report = await buildObservationExport(input);
  const uri = await shareTextFile(report.text, report.fileName, report.format);
  return {
    fileName: report.fileName,
    uri,
    recordCount: report.recordCount,
  };
}
