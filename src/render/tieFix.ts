/**
 * Some of Bob's painted frames grow a thin coiled "necktie" straight up behind
 * the ear. It is a stray stroke, not part of the suit. This strips that coil
 * in place: a morphological opening drops anything in the head band too thin
 * to be the skull, and only the part behind the head (sprites face right) is
 * erased. The face, sunglasses, beard and the real hanging tie are thick
 * enough to survive.
 *
 * Returns how many pixels were cleared.
 */
export function stripFlyingTie(data: Uint8ClampedArray, width: number, height: number): number {
  if (width < 8 || height < 8 || data.length < width * height * 4) return 0;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let count = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[row + x * 4 + 3] > 40) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        count++;
      }
    }
  }
  if (count < 40) return 0;

  const figH = Math.max(1, maxY - minY);
  const y0 = minY;
  const y1 = Math.min(height, minY + Math.round(figH * 0.3));
  const bandH = y1 - y0;
  if (bandH < 6) return 0;

  // Half-resolution on tall frames so startup stays quick. The coil is dozens
  // of pixels wide at 2048, so a 2px cell still covers it.
  const step = figH > 900 ? 2 : 1;
  const x0 = Math.max(0, minX - 4);
  const x1 = Math.min(width, maxX + 5);
  const bw = Math.max(1, Math.ceil((x1 - x0) / step));
  const bh = Math.max(1, Math.ceil(bandH / step));
  const mask = new Uint8Array(bw * bh);

  for (let y = y0; y < y1; y += step) {
    const row = y * width * 4;
    const dy = Math.floor((y - y0) / step);
    const dst = dy * bw;
    for (let x = x0; x < x1; x += step) {
      if (data[row + x * 4 + 3] > 90) mask[dst + Math.floor((x - x0) / step)] = 1;
    }
  }

  const iterations = Math.max(2, Math.min(9, Math.round((figH * 9) / 1800 / step)));
  const opened = openingCross(mask, bw, bh, iterations);

  let sumX = 0;
  let nOpen = 0;
  for (let i = 0; i < opened.length; i++) {
    if (opened[i]) {
      sumX += i % bw;
      nOpen++;
    }
  }
  if (nOpen < 8) return 0;
  const cx = sumX / nOpen;

  const kill = new Uint8Array(opened.length);
  for (let i = 0; i < opened.length; i++) {
    if (mask[i] && !opened[i] && i % bw < cx - 2) kill[i] = 1;
  }
  // Eat the antialiased fringe around the coil.
  const killDilated = dilateCross(kill, bw, bh);

  let removed = 0;
  for (let y = y0; y < y1; y++) {
    const dy = Math.min(bh - 1, Math.floor((y - y0) / step));
    const srcRow = y * width * 4;
    for (let x = x0; x < x1; x++) {
      const dx = Math.min(bw - 1, Math.floor((x - x0) / step));
      if (!killDilated[dy * bw + dx]) continue;
      const p = srcRow + x * 4;
      if (data[p + 3] !== 0) {
        data[p + 3] = 0;
        removed++;
      }
    }
  }
  return removed;
}

function openingCross(src: Uint8Array, w: number, h: number, iterations: number): Uint8Array {
  const cur = new Uint8Array(src);
  const tmp = new Uint8Array(src.length);
  for (let k = 0; k < iterations; k++) {
    tmp.fill(0);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        if (cur[i] && cur[i - 1] && cur[i + 1] && cur[i - w] && cur[i + w]) tmp[i] = 1;
      }
    }
    cur.set(tmp);
  }
  for (let k = 0; k < iterations; k++) {
    dilateInto(cur, tmp, w, h);
    cur.set(tmp);
  }
  return cur;
}

function dilateCross(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(src.length);
  dilateInto(src, out, w, h);
  return out;
}

function dilateInto(input: Uint8Array, output: Uint8Array, w: number, h: number): void {
  output.fill(0);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      if (!input[i]) continue;
      output[i] = 1;
      if (x > 0) output[i - 1] = 1;
      if (x + 1 < w) output[i + 1] = 1;
      if (y > 0) output[i - w] = 1;
      if (y + 1 < h) output[i + w] = 1;
    }
  }
}
