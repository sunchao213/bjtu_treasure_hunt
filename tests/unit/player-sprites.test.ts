import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DIRECTIONS, PLAYER_ANIMATIONS } from '../../src/campus-3d/animation';
import { SPRITE_SHEETS } from '../../src/config/game-assets';

const walkSheet = SPRITE_SHEETS.find((sheet) => sheet.key === 'player-walk')!;

// Decode the shipped RGBA PNG, including PNG's per-row filters, so the test
// catches actual stray pixels rather than just checking manifest dimensions.
function walkPixels() {
  const png = readFileSync(new URL(`../../public/${walkSheet.path}`, import.meta.url));
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  expect([png[24], png[25], png[28]]).toEqual([8, 6, 0]);
  const chunks: Buffer[] = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT') {
      chunks.push(png.subarray(offset + 8, offset + 8 + length));
    }
    offset += length + 12;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    expect(filter).toBeLessThanOrEqual(4);
    for (let x = 0; x < stride; x++) {
      const index = y * stride + x;
      const left = x >= 4 ? pixels[index - 4]! : 0;
      const up = y > 0 ? pixels[index - stride]! : 0;
      const upperLeft = x >= 4 && y > 0 ? pixels[index - stride - 4]! : 0;
      const estimate = left + up - upperLeft;
      const distances = [left, up, upperLeft].map((value) => Math.abs(estimate - value));
      const paeth = [left, up, upperLeft][distances.indexOf(Math.min(...distances))]!;
      const predictor = [0, left, up, Math.floor((left + up) / 2), paeth][filter]!;
      pixels[index] = (raw[y * (stride + 1) + x + 1]! + predictor) & 255;
    }
  }
  return { width, height, pixels };
}

const image = walkPixels();
const animation = PLAYER_ANIMATIONS.walk;

describe('production player walk sprite cleanup', () => {
  it('checks the production player sheet with the shared renderer dimensions', () => {
    expect(walkSheet.frameWidth).toBe(animation.width);
    expect(walkSheet.frameHeight).toBe(animation.height);
    expect(image.width).toBe(animation.width * animation.frames * DIRECTIONS.length);
    expect(image.height).toBe(animation.height);
  });

  it.each(DIRECTIONS)('%s: all walk frames have a clean gap above the head', (direction) => {
    for (let frame = 0; frame < animation.frames; frame++) {
      const startX = (DIRECTIONS.indexOf(direction) * animation.frames + frame) * animation.width;
      const visibleRows: number[] = [];
      for (let y = 0; y < image.height; y++) {
        for (let x = startX; x < startX + animation.width; x++) {
          if (image.pixels[(y * image.width + x) * 4 + 3]! > 0) {
            visibleRows.push(y);
            break;
          }
        }
      }
      // The old sheet had shoe fragments from the idle row at y=6..10.
      expect(visibleRows[0]).toBeGreaterThanOrEqual(16);
      expect(visibleRows[0]).toBeLessThanOrEqual(17);
      expect(visibleRows.at(-1)).toBe(155);
    }
  });
});
