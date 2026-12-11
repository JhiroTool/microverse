/**
 * Generates the temporary Microverse icon set.
 *
 * The mark is a set of topographic contour rings with a small sun — a calm,
 * replaceable placeholder that matches the app's palette. Everything is drawn
 * analytically into RGBA buffers so the repository needs no binary tooling.
 *
 * Replace the PNGs in assets/images/ with final artwork whenever it exists;
 * nothing in the app reads this script at runtime.
 */
import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, 'assets/images');

const BACKGROUND = [16, 26, 22];
const MOSS = [120, 150, 109];
const SUN = [214, 182, 118];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1,
    );
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function blend(pixel, color, alpha) {
  const clamped = Math.min(1, Math.max(0, alpha));
  pixel[0] = pixel[0] * (1 - clamped) + color[0] * clamped;
  pixel[1] = pixel[1] * (1 - clamped) + color[1] * clamped;
  pixel[2] = pixel[2] * (1 - clamped) + color[2] * clamped;
}

const RINGS = [0.285, 0.205, 0.125];

function renderMark(size, { opaqueBackground, markScale }) {
  const rgba = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const pixel = opaqueBackground ? [...BACKGROUND, 255] : [0, 0, 0, 0];

      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const mu = (u - 0.5) / markScale + 0.5;
      const mv = (v - 0.5) / markScale + 0.5;

      const inside = mu >= -0.05 && mu <= 1.05 && mv >= -0.05 && mv <= 1.05;
      if (inside) {
        const distance = Math.hypot(mu - 0.5, (mv - 0.52) * 1.06);

        for (const radius of RINGS) {
          const halfWidth = 0.0135;
          const coverage =
            1 - smoothstep(halfWidth - 0.005, halfWidth + 0.005, Math.abs(distance - radius));
          if (coverage > 0) {
            blend(pixel, MOSS, coverage * 0.95);
          }
        }

        const sunDistance = Math.hypot(mu - 0.5, mv - 0.222);
        const sunCoverage = 1 - smoothstep(0.034, 0.042, sunDistance);
        if (sunCoverage > 0) {
          blend(pixel, SUN, sunCoverage);
        }
      }

      const offset = (y * size + x) * 4;
      rgba[offset] = Math.round(pixel[0]);
      rgba[offset + 1] = Math.round(pixel[1]);
      rgba[offset + 2] = Math.round(pixel[2]);
      rgba[offset + 3] = Math.round(pixel[3]);
    }
  }

  return encodePng(size, size, rgba);
}

mkdirSync(OUT_DIR, { recursive: true });

writeFileSync(
  resolve(OUT_DIR, 'icon.png'),
  renderMark(1024, { opaqueBackground: true, markScale: 1.15 }),
);
writeFileSync(
  resolve(OUT_DIR, 'adaptive-icon.png'),
  renderMark(1024, { opaqueBackground: false, markScale: 0.64 }),
);
writeFileSync(
  resolve(OUT_DIR, 'splash-icon.png'),
  renderMark(512, { opaqueBackground: false, markScale: 1.05 }),
);

console.log('Generated assets/images/icon.png, adaptive-icon.png and splash-icon.png');
