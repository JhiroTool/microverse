import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import {
  ARCHIVE_EXTENSION,
  MAX_ARCHIVE_CHARS,
  type MicroverseArchive,
} from '@/domain/archives/types';
import { archiveFileName } from '@/domain/archives/types';
import { ArchiveError } from './worldArchiveService';

const EXPORT_DIRECTORY = `${FileSystem.cacheDirectory ?? ''}microverse-exports/`;

async function ensureExportDirectory(): Promise<void> {
  if (!FileSystem.cacheDirectory) {
    throw new ArchiveError('invalid', 'This device has no writable application cache.');
  }
  const info = await FileSystem.getInfoAsync(EXPORT_DIRECTORY);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(EXPORT_DIRECTORY, { intermediates: true });
  }
}

/** Writes a portable archive to app cache, then hands it to Android sharing. */
export async function shareArchive(
  archive: MicroverseArchive,
  fileName: string,
): Promise<string> {
  await ensureExportDirectory();
  const json = JSON.stringify(archive);
  if (json.length > MAX_ARCHIVE_CHARS) {
    throw new ArchiveError('too_large', 'This archive is too large to export.');
  }
  const safeName = fileName.endsWith(ARCHIVE_EXTENSION)
    ? fileName
    : archiveFileName(fileName);
  const uri = `${EXPORT_DIRECTORY}${safeName}`;
  await FileSystem.writeAsStringAsync(uri, json, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    return uri;
  }
  await Sharing.shareAsync(uri, {
    mimeType: 'application/json',
    dialogTitle: 'Save Microverse archive',
    UTI: 'public.json',
  });
  // The target app may still hold this URI after the share sheet closes. Keep
  // the staging file and remove it through the explicit temporary-file action.
  return uri;
}

export async function shareWorldArchive(archive: MicroverseArchive, name: string): Promise<string> {
  return shareArchive(archive, archiveFileName(name));
}

export interface PickedArchive {
  text: string;
  name: string;
  size: number;
  uri: string;
}

async function shareLocalFile(
  text: string,
  fileName: string,
  mimeType: string,
  title: string,
  maxChars: number,
): Promise<string> {
  await ensureExportDirectory();
  if (text.length > maxChars) {
    throw new ArchiveError('too_large', 'This file is too large to export.');
  }
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 96);
  const uri = `${EXPORT_DIRECTORY}${safeName}`;
  await FileSystem.writeAsStringAsync(uri, text, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    return uri;
  }
  await Sharing.shareAsync(uri, {
    mimeType,
    dialogTitle: title,
    UTI: mimeType === 'text/csv' ? 'public.comma-separated-values-text' : 'public.json',
  });
  return uri;
}

/** Shares a bounded JSON document the app produced locally. */
export async function shareJsonDocument(
  text: string,
  fileName: string,
  title: string,
): Promise<string> {
  return shareLocalFile(text, fileName, 'application/json', title, MAX_ARCHIVE_CHARS);
}

/** Shares a small local observation CSV or JSON through Android's sheet. */
export async function shareTextFile(
  text: string,
  fileName: string,
  format: 'csv' | 'json',
): Promise<string> {
  return shareLocalFile(
    text,
    fileName,
    format === 'csv' ? 'text/csv' : 'application/json',
    format === 'csv' ? 'Save Microverse observation CSV' : 'Save Microverse observation report',
    5 * 1024 * 1024,
  );
}

export async function pickArchive(): Promise<PickedArchive | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) {
    return null;
  }
  const asset = result.assets[0];
  if (!asset) {
    return null;
  }
  if (typeof asset.size === 'number' && asset.size > MAX_ARCHIVE_CHARS) {
    throw new ArchiveError('too_large', 'This file is too large to import safely.');
  }
  const text = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  if (text.length > MAX_ARCHIVE_CHARS) {
    throw new ArchiveError('too_large', 'This file is too large to import safely.');
  }
  return {
    text,
    name: asset.name ?? archiveFileName('imported'),
    size: asset.size ?? text.length,
    uri: asset.uri,
  };
}

export async function cleanupPickedArchive(picked: PickedArchive): Promise<void> {
  try {
    if (picked.uri.startsWith(FileSystem.cacheDirectory ?? '\u0000')) {
      await FileSystem.deleteAsync(picked.uri, { idempotent: true });
    }
  } catch {
    // Temporary cleanup is best-effort.
  }
}

export async function clearTemporaryArchives(): Promise<void> {
  if (!FileSystem.cacheDirectory) {
    return;
  }
  try {
    const info = await FileSystem.getInfoAsync(EXPORT_DIRECTORY);
    if (info.exists) {
      await FileSystem.deleteAsync(EXPORT_DIRECTORY, { idempotent: true });
    }
  } catch {
    // Nothing to clean.
  }
}

export async function temporaryArchiveBytes(): Promise<number> {
  if (!FileSystem.cacheDirectory) {
    return 0;
  }
  try {
    const info = await FileSystem.getInfoAsync(EXPORT_DIRECTORY);
    if (!info.exists || info.isDirectory !== true) {
      return 0;
    }
    const files = await FileSystem.readDirectoryAsync(EXPORT_DIRECTORY);
    let total = 0;
    for (const file of files) {
      const fileInfo = await FileSystem.getInfoAsync(`${EXPORT_DIRECTORY}${file}`);
      if (fileInfo.exists && typeof fileInfo.size === 'number') {
        total += fileInfo.size;
      }
    }
    return total;
  } catch {
    return 0;
  }
}
