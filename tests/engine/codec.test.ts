import { describe, expect, it } from 'vitest';

import { TERRAIN_CHUNK_SIZE } from '@/domain/terrain/constants';
import {
  createTerrainGrid,
  hashTerrainGrid,
  indexOf,
  planeAt,
} from '@/domain/terrain/grid';
import {
  TerrainCodecError,
  applyChunk,
  chunkBounds,
  decodeChunk,
  encodeChunk,
  totalChunkCount,
} from '@/engine/terrain/codec';

function sampleGrid(width = 24, height = 24) {
  const grid = createTerrainGrid(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = indexOf(grid, x, y);
      grid.substrate[index] = (x + y) % 5;
      grid.elevation[index] = (x * 3 + y) % 8;
      grid.water[index] = (x + y) % 3 === 0 ? 200 : 0;
      grid.moisture[index] = (x * 7) % 256;
      grid.fertility[index] = (y * 11) % 256;
      grid.vegetation[index] = (x * y) % 256;
    }
  }
  return grid;
}

describe('terrain chunk codec', () => {
  it('round-trips every plane of a world', () => {
    const source = sampleGrid(24, 24);
    const restored = createTerrainGrid(24, 24);

    const chunks = totalChunkCount(source.width, source.height);
    expect(chunks).toBe(4);

    for (let chunkIndex = 0; chunkIndex < chunks; chunkIndex += 1) {
      const chunkX = chunkIndex % 2;
      const chunkY = Math.floor(chunkIndex / 2);
      const decoded = decodeChunk(encodeChunk(source, chunkX, chunkY));
      applyChunk(restored, { ...decoded, chunkX, chunkY });
    }

    expect(hashTerrainGrid(restored)).toBe(hashTerrainGrid(source));
  });

  it('clips edge chunks to the world size', () => {
    const grid = sampleGrid(24, 24);
    const bounds = chunkBounds(24, 24, 1, 1);

    expect(bounds.width).toBe(8);
    expect(bounds.height).toBe(8);

    const decoded = decodeChunk(encodeChunk(grid, 1, 1));
    expect(decoded.width).toBe(8);
  });

  it('handles full 16 × 16 chunks', () => {
    const grid = sampleGrid(48, 48);
    expect(totalChunkCount(48, 48)).toBe(9);

    const decoded = decodeChunk(encodeChunk(grid, 0, 0));
    expect(decoded.width).toBe(TERRAIN_CHUNK_SIZE);
    expect(decoded.height).toBe(TERRAIN_CHUNK_SIZE);
    expect(planeAt(decoded.planes.elevation, 0)).toBe(grid.elevation[0]);
  });

  it('rejects corrupt headers', () => {
    const bytes = encodeChunk(sampleGrid(), 0, 0);
    const corrupt = bytes.slice();
    corrupt[0] = 0;

    expect(() => decodeChunk(corrupt)).toThrow(TerrainCodecError);
  });

  it('rejects unsupported schema versions', () => {
    const bytes = encodeChunk(sampleGrid(), 0, 0);
    const future = bytes.slice();
    future[4] = 99;

    expect(() => decodeChunk(future)).toThrow(/schema version/);
  });

  it('rejects truncated or padded data', () => {
    const bytes = encodeChunk(sampleGrid(), 0, 0);

    expect(() => decodeChunk(bytes.slice(0, bytes.length - 1))).toThrow(TerrainCodecError);
    expect(() => decodeChunk(bytes.slice(0, 4))).toThrow(TerrainCodecError);
  });

  it('rejects invalid terrain values instead of repairing them', () => {
    const bytes = encodeChunk(sampleGrid(), 0, 0);
    // Substrate plane starts after the 8-byte header.
    const corrupt = bytes.slice();
    corrupt[8] = 200;

    expect(() => decodeChunk(corrupt)).toThrow(TerrainCodecError);
  });

  it('refuses to apply a chunk whose dimensions do not match the target', () => {
    const grid = sampleGrid(24, 24);
    // The edge chunk of a 24 × 24 world is 8 × 8, not a full 16 × 16 chunk.
    const decoded = decodeChunk(encodeChunk(grid, 1, 1));

    expect(() => applyChunk(grid, { ...decoded, chunkX: 0, chunkY: 0 })).toThrow(
      TerrainCodecError,
    );
  });
});
