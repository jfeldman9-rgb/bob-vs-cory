import { describe, expect, it } from 'vitest';
import { stripFlyingTie } from '../src/render/tieFix';

function blank(w: number, h: number): Uint8ClampedArray {
  return new Uint8ClampedArray(w * h * 4);
}

function fill(data: Uint8ClampedArray, w: number, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = (y * w + x) * 4;
      data[p] = 40;
      data[p + 1] = 40;
      data[p + 2] = 48;
      data[p + 3] = 255;
    }
  }
}

function opaque(data: Uint8ClampedArray, w: number, x: number, y: number): boolean {
  return data[(y * w + x) * 4 + 3] > 0;
}

describe('flying tie cleanup', () => {
  it('erases a thin coil behind the head and keeps the skull', () => {
    const w = 90;
    const h = 860;
    const data = blank(w, h);
    // Tall figure so the opening radius matches a real 1800px frame, scaled down.
    fill(data, w, 36, 24, 70, 90);
    fill(data, w, 40, 90, 66, 840);
    // Coil behind the ear (sprites face right, so behind is to the left).
    fill(data, w, 22, 36, 26, 78);

    const removed = stripFlyingTie(data, w, h);
    expect(removed).toBeGreaterThan(0);
    expect(opaque(data, w, 23, 50)).toBe(false);
    expect(opaque(data, w, 50, 50)).toBe(true);
    // The hanging tie is below the head band and stays.
    expect(opaque(data, w, 52, 400)).toBe(true);
  });

  it('does nothing to an empty image', () => {
    const data = blank(16, 16);
    expect(stripFlyingTie(data, 16, 16)).toBe(0);
  });
});
