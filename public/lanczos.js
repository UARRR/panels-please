// Separable Lanczos-3. Map destination pixel centers back to the original scan,
// widening the kernel for reductions to avoid aliasing thin lines.
export function weights(length, start, end, origin, scale) {
  const cutoff = Math.min(1, scale);
  const radius = 3 / cutoff;
  const rows = [];
  for (let i = start; i < end; i++) {
    const center = (i + 0.5 - origin) / scale - 0.5;
    const first = Math.max(0, Math.ceil(center - radius));
    const last = Math.min(length - 1, Math.floor(center + radius));
    const taps = new Float32Array(last - first + 1);
    let sum = 0;
    for (let j = first; j <= last; j++) {
      const x = Math.PI * (j - center) * cutoff;
      const weight = x === 0 ? 1 : (3 * Math.sin(x) * Math.sin(x / 3)) / (x * x);
      taps[j - first] = weight;
      sum += weight;
    }
    for (let j = 0; j < taps.length; j++) taps[j] /= sum;
    rows.push({ first, taps });
  }
  return rows;
}

// Keep signed, unclamped intermediate RGB values until both passes finish.
export function horizontal(data, offset, columns, row) {
  let out = 0;
  for (let x = 0; x < columns.length; x++) {
    const { first, taps } = columns[x];
    let r = 0, g = 0, b = 0;
    for (let j = 0, p = offset + first * 4; j < taps.length; j++, p += 4) {
      r += data[p] * taps[j];
      g += data[p + 1] * taps[j];
      b += data[p + 2] * taps[j];
    }
    row[out++] = r;
    row[out++] = g;
    row[out++] = b;
  }
}
