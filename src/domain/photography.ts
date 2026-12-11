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

export const PHOTO_FRAMES = [
  { id: 'full', label: 'Full view', aspectRatio: null },
  { id: 'square', label: 'Square', aspectRatio: 1 },
  { id: 'landscape', label: 'Landscape', aspectRatio: 16 / 9 },
] as const;

export type PhotoFrameId = (typeof PHOTO_FRAMES)[number]['id'];

export function photoCrop(width: number, height: number, frame: PhotoFrameId) {
  const aspect = PHOTO_FRAMES.find(({ id }) => id === frame)?.aspectRatio;
  if (!aspect || width <= 0 || height <= 0) {
    return { x: 0, y: 0, width, height };
  }
  const croppedWidth = Math.min(width, height * aspect);
  const croppedHeight = Math.min(height, width / aspect);
  return {
    x: (width - croppedWidth) / 2,
    y: (height - croppedHeight) / 2,
    width: croppedWidth,
    height: croppedHeight,
  };
}
