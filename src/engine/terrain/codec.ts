import {
  MAX_ELEVATION,
  TERRAIN_CHUNK_SIZE,
  TERRAIN_SCHEMA_VERSION,
} from '@/domain/terrain/constants';
import { chunkCountFor } from '@/domain/terrain/grid';
import { isSubstrateId, type TerrainGrid, type TerrainPlaneKey } from '@/domain/terrain/types';

const MAGIC = 0x4d565443; // "MVTC"
const HEADER_SIZE = 8;
const PLANE_KEYS: readonly TerrainPlaneKey[] = [
  'substrate',
  'elevation',
  'water',
  'moisture',
  'fertility',
  'vegetation',
];

export class TerrainCodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TerrainCodecError';
  }
}

export interface DecodedChunk {
  chunkX: number;
  chunkY: number;
  width: number;
  height: number;
  planes: Record<TerrainPlaneKey, Uint8Array>;
}

export interface ChunkCoordinates {
  chunkX: number;
  chunkY: number;
  width: number;
  height: number;
}

/** Tile bounds of a chunk, clipped to the world. */
export function chunkBounds(
  worldWidth: number,
  worldHeight: number,
  chunkX: number,
  chunkY: number,
): ChunkCoordinates {
  const startX = chunkX * TERRAIN_CHUNK_SIZE;
  const startY = chunkY * TERRAIN_CHUNK_SIZE;
  return {
    chunkX,
    chunkY,
    width: Math.max(0, Math.min(TERRAIN_CHUNK_SIZE, worldWidth - startX)),
    height: Math.max(0, Math.min(TERRAIN_CHUNK_SIZE, worldHeight - startY)),
  };
}

/**
 * Encodes one chunk: an 8-byte header (magic, schema version, width, height,
 * plane count) followed by the chunk's slices of each plane. 16 × 16 chunks are
 * 1.5 KB, so a 64 × 64 world persists as 24 KB across 16 rows.
 */
export function encodeChunk(grid: TerrainGrid, chunkX: number, chunkY: number): Uint8Array {
  const bounds = chunkBounds(grid.width, grid.height, chunkX, chunkY);
  if (bounds.width <= 0 || bounds.height <= 0) {
    throw new TerrainCodecError('Chunk lies outside the world.');
  }

  const tileCount = bounds.width * bounds.height;
  const bytes = new Uint8Array(HEADER_SIZE + tileCount * PLANE_KEYS.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  bytes[4] = TERRAIN_SCHEMA_VERSION;
  bytes[5] = bounds.width;
  bytes[6] = bounds.height;
  bytes[7] = PLANE_KEYS.length;

  let offset = HEADER_SIZE;
  for (const key of PLANE_KEYS) {
    const plane = grid[key];
    for (let y = 0; y < bounds.height; y += 1) {
      const rowStart = (bounds.chunkY * TERRAIN_CHUNK_SIZE + y) * grid.width + bounds.chunkX * TERRAIN_CHUNK_SIZE;
      for (let x = 0; x < bounds.width; x += 1) {
        bytes[offset] = plane[rowStart + x] ?? 0;
        offset += 1;
      }
    }
  }

  return bytes;
}

/**
 * Decodes and fully validates a chunk. Corrupt bytes raise `TerrainCodecError`
 * instead of being repaired; a saved world is never silently regenerated.
 */
export function decodeChunk(bytes: Uint8Array): DecodedChunk {
  if (bytes.length < HEADER_SIZE) {
    throw new TerrainCodecError('Terrain chunk is too short.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) {
    throw new TerrainCodecError('Terrain chunk header is invalid.');
  }
  const schemaVersion = bytes[4] ?? 0;
  if (schemaVersion !== TERRAIN_SCHEMA_VERSION) {
    throw new TerrainCodecError(`Unsupported terrain schema version ${schemaVersion}.`);
  }
  const width = bytes[5] ?? 0;
  const height = bytes[6] ?? 0;
  const planeCount = bytes[7] ?? 0;
  if (width <= 0 || height <= 0 || width > TERRAIN_CHUNK_SIZE || height > TERRAIN_CHUNK_SIZE) {
    throw new TerrainCodecError('Terrain chunk dimensions are invalid.');
  }
  if (planeCount !== PLANE_KEYS.length) {
    throw new TerrainCodecError('Terrain chunk plane count is invalid.');
  }

  const tileCount = width * height;
  const expected = HEADER_SIZE + tileCount * planeCount;
  if (bytes.length !== expected) {
    throw new TerrainCodecError('Terrain chunk length does not match its header.');
  }

  const planes = {} as Record<TerrainPlaneKey, Uint8Array>;
  let offset = HEADER_SIZE;
  for (const key of PLANE_KEYS) {
    const plane = new Uint8Array(tileCount);
    for (let index = 0; index < tileCount; index += 1) {
      plane[index] = bytes[offset] ?? 0;
      offset += 1;
    }
    planes[key] = plane;
  }

  for (let index = 0; index < tileCount; index += 1) {
    if (!isSubstrateId(planes.substrate[index] ?? -1)) {
      throw new TerrainCodecError('Terrain chunk contains an unsupported substrate.');
    }
    if ((planes.elevation[index] ?? 0) > MAX_ELEVATION) {
      throw new TerrainCodecError('Terrain chunk contains an out-of-range elevation.');
    }
  }

  return { chunkX: 0, chunkY: 0, width, height, planes };
}

/** Writes a decoded chunk back into a grid at the given chunk coordinates. */
export function applyChunk(grid: TerrainGrid, decoded: DecodedChunk): void {
  const bounds = chunkBounds(grid.width, grid.height, decoded.chunkX, decoded.chunkY);
  if (bounds.width !== decoded.width || bounds.height !== decoded.height) {
    throw new TerrainCodecError('Terrain chunk dimensions do not match the world.');
  }
  for (const key of PLANE_KEYS) {
    const plane = grid[key];
    const source = decoded.planes[key];
    for (let y = 0; y < decoded.height; y += 1) {
      const rowStart = (decoded.chunkY * TERRAIN_CHUNK_SIZE + y) * grid.width + decoded.chunkX * TERRAIN_CHUNK_SIZE;
      for (let x = 0; x < decoded.width; x += 1) {
        plane[rowStart + x] = source[y * decoded.width + x] ?? 0;
      }
    }
  }
}

export function chunkIndexFor(chunkX: number, chunkY: number, columns: number): number {
  return chunkY * columns + chunkX;
}

export function totalChunkCount(width: number, height: number): number {
  const { columns, rows } = chunkCountFor(width, height);
  return columns * rows;
}
