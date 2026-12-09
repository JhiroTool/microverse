import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import {
  isPhotoSizeAllowed,
  photoBytesFromBase64,
  photoFileName,
} from '@/domain/photography';

/**
 * Local photography output.
 *
 * The caller passes a PNG captured from the real world canvas. Nothing here
 * reads or changes world state, and no camera or broad storage permission is
 * requested: the file is staged in app cache and handed to the Android share
 * sheet, where the user can save it.
 */

export class PhotographyError extends Error {
  readonly code: 'empty' | 'too_large' | 'no_storage' | 'unsupported';
  constructor(code: PhotographyError['code'], message: string) {
    super(message);
    this.name = 'PhotographyError';
    this.code = code;
  }
}

export interface CapturedPhoto {
  uri: string;
  bytes: number;
  shared: boolean;
}

export async function saveCapturedPhoto(
  base64: string,
  worldName: string,
  capturedAt: number,
): Promise<CapturedPhoto> {
  if (!base64 || base64.length === 0) {
    throw new PhotographyError('empty', 'The world canvas did not return an image.');
  }
  const approximateBytes = photoBytesFromBase64(base64.length);
  if (!isPhotoSizeAllowed(approximateBytes)) {
    throw new PhotographyError('too_large', 'This photo is too large to save.');
  }
  const cache = FileSystem.cacheDirectory;
  if (!cache) {
    throw new PhotographyError('no_storage', 'This device has no writable app cache.');
  }
  const directory = `${cache}microverse-photos/`;
  const info = await FileSystem.getInfoAsync(directory);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  }
  const uri = `${directory}${photoFileName(worldName, capturedAt)}`;
  await FileSystem.writeAsStringAsync(uri, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  let shared = false;
  try {
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, {
        mimeType: 'image/png',
        dialogTitle: 'Save Microverse photo',
        UTI: 'public.png',
      });
      shared = true;
    }
  } catch {
    // The file remains in app cache even if the share sheet is dismissed.
  }
  return { uri, bytes: approximateBytes, shared };
}

/** Removes staged photos. Called explicitly; never deletes world data. */
export async function clearStagedPhotos(): Promise<number> {
  const cache = FileSystem.cacheDirectory;
  if (!cache) {
    return 0;
  }
  const directory = `${cache}microverse-photos/`;
  try {
    const info = await FileSystem.getInfoAsync(directory);
    if (!info.exists) {
      return 0;
    }
    const files = await FileSystem.readDirectoryAsync(directory);
    let total = 0;
    for (const file of files) {
      const fileInfo = await FileSystem.getInfoAsync(`${directory}${file}`);
      if (fileInfo.exists && typeof fileInfo.size === 'number') {
        total += fileInfo.size;
      }
    }
    await FileSystem.deleteAsync(directory, { idempotent: true });
    return total;
  } catch {
    return 0;
  }
}
