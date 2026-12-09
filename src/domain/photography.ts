/**
 * Photography output rules.
 *
 * Pure helpers so the capture path can be validated without a device. A photo
 * is a PNG of the rendered canvas; no generative service and no world state are
 * involved.
 */

export const MAX_PHOTO_BYTES = 12 * 1024 * 1024;

export const PHOTO_FORMATS = [{ id: 'png', label: 'PNG', mimeType: 'image/png' }] as const;

export type PhotoFormatId = (typeof PHOTO_FORMATS)[number]['id'];

export function safePhotoBaseName(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9._ -]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : 'microverse-world';
}

export function photoFileName(worldName: string, capturedAt: number): string {
  const stamp = new Date(capturedAt)
    .toISOString()
    .replace(/[:.]/g, '-')
    .slice(0, 19);
  return `${safePhotoBaseName(worldName)}-${stamp}.png`;
}

export function photoBytesFromBase64(base64Length: number): number {
  return Math.max(0, Math.floor((base64Length * 3) / 4));
}

export function isPhotoSizeAllowed(bytes: number): boolean {
  return bytes > 0 && bytes <= MAX_PHOTO_BYTES;
}
