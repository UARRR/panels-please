import { weights, horizontal } from "./lanczos.js";
import { bounds } from "./geometry.js";

export const defaultPadding = 4;

// Bounding rectangle of the artwork in slide coordinates, before clipping.
export function artworkRect(source, panel, width, height) {
  const { points, scale, x, y } = panel;
  const [l, t, r, b] = bounds(points);
  const sw = source.naturalWidth || source.width,
    sh = source.naturalHeight || source.height;
  const margin = Math.min(width, height) * ((panel.padding ?? defaultPadding) / 100);
  const k =
    (Math.min(
      (width - 2 * margin) / ((r - l) * sw),
      (height - 2 * margin) / ((b - t) * sh),
    ) *
      scale) /
    100;
  const w = (r - l) * sw * k,
    h = (b - t) * sh * k;
  return {
    x: width * (0.5 + x) - w / 2,
    y: height * (0.5 + y) - h / 2,
    width: w,
    height: h,
    k,
  };
}
export function render(
  canvas,
  source,
  panel,
  settings,
  width = settings.width,
) {
  const height = Math.round((width * settings.height) / settings.width);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  const { points } = panel;
  const [l, t] = bounds(points);
  const sw = source.naturalWidth || source.width,
    sh = source.naturalHeight || source.height;
  const box = artworkRect(source, panel, width, height);
  ctx.translate(box.x, box.y);
  ctx.scale(box.k, box.k);
  ctx.translate(-sw * l, -sh * t);
  ctx.beginPath();
  points.forEach(([a, b]) => ctx.lineTo(a * sw, b * sh));
  ctx.closePath();
  ctx.clip();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0);
  return canvas;
}

// Measure the visible ink and washes inside a clipped, centered sample.
// Ignore isolated specks near the paper edges.
export function opticalFit({ data, width, height }) {
  const columns = new Uint16Array(width);
  const rows = new Uint16Array(height);
  let dark = 0;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const value = Math.min(data[i], data[i + 1], data[i + 2]);
      if (value >= 235) continue;
      columns[x]++;
      rows[y]++;
      if (value < 140) dark++;
    }
  }
  function extent(counts) {
    const first = counts.findIndex((n) => n >= 2);
    if (first < 0) return 0;
    let last = counts.length - 1;
    while (counts[last] < 2) last--;
    return (last - first + 1) / counts.length;
  }
  const w = extent(columns),
    h = extent(rows);
  if (!w || !h) return 1;
  // Aim for 80% across the short axis and 72% along a 4:3 long axis.
  // Darker drawings get a little more room. Leave sparse strips readable.
  const ink = dark / (width * height * w * h);
  const target = 0.8 + Math.max(-0.02, Math.min(0.02, (0.135 - ink) * 0.3));
  const short = Math.min(width, height);
  const limit = (size) => target - Math.min(0.08, 0.32 * (1 - short / size));
  const fit = Math.min(1, limit(width) / w, limit(height) / h);
  return 1 - (1 - fit) * Math.min(1, (w * h) / 0.55);
}

// Keep automatic framing independent of manual scale, position and undo history.
const fits = new WeakMap();
let sample;
export function framedSlide(source, panel, settings) {
  if (!source || !panel) return panel;
  const ratio = settings.width / settings.height;
  const key = JSON.stringify([ratio, panel.points]);
  let cached = fits.get(panel);
  if (cached?.key !== key || cached.source !== source) {
    sample ??= document.createElement("canvas");
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    const width = Math.max(1, Math.round(256 * Math.min(1, ratio)));
    render(
      sample,
      source,
      { points: panel.points, x: 0, y: 0, scale: 100 },
      settings,
      width,
    );
    const fit = opticalFit(ctx.getImageData(0, 0, width, sample.height));
    cached = { key, source, fit };
    fits.set(panel, cached);
  }
  // Apply global padding after sampling so optical fitting never cancels it out.
  return { ...panel, scale: panel.scale * cached.fit, padding: settings.padding };
}

// Export in strips so even a large scan never needs a full-size intermediate.
// Clip before filtering to keep ink from adjacent panels out of the kernel.
export async function renderExport(canvas, source, panel, { width, height }) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  const box = artworkRect(source, panel, width, height);
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(width, Math.ceil(box.x + box.width));
  const y1 = Math.min(height, Math.ceil(box.y + box.height));
  if (x1 <= x0 || y1 <= y0) return;

  const sw = source.naturalWidth, sh = source.naturalHeight;
  const [l, t, r, b] = bounds(panel.points);
  const left = Math.floor(l * sw), top = Math.floor(t * sh);
  const w = Math.ceil(r * sw) - left, h = Math.ceil(b * sh) - top;
  const cols = weights(w, x0, x1, box.x - (l * sw - left) * box.k, box.k);
  const rows = weights(h, y0, y1, box.y - (t * sh - top) * box.k, box.k);
  const strip = document.createElement("canvas");
  strip.width = w;
  strip.height = Math.min(h, 128);
  const input = strip.getContext("2d", { willReadFrequently: true });
  const outline = new Path2D();
  for (const [x, y] of panel.points) outline.lineTo(x * sw - left, y * sh - top);
  outline.closePath();

  const buffer = ctx.createImageData(cols.length, 64);
  const stride = cols.length * 3;
  const sum = new Float32Array(stride);
  const cache = Array.from({ length: Math.max(...rows.map(row => row.taps.length)) },
    () => new Float32Array(stride));
  let next = rows[0].first, base = -128, pixels;
  let lastYield = performance.now();
  for (let y = 0; y < rows.length; y++) {
    const { first, taps } = rows[y];
    // Rows enter the filter in order and can be reused across output lines.
    for (; next < first + taps.length; next++) {
      if (next >= base + strip.height) {
        base = next;
        input.fillStyle = "#fff";
        input.fillRect(0, 0, w, strip.height);
        input.save();
        input.translate(0, -base);
        input.clip(outline);
        input.drawImage(source, -left, -top);
        input.restore();
        pixels = input.getImageData(0, 0, w, strip.height).data;
      }
      horizontal(pixels, (next - base) * w * 4, cols, cache[next % cache.length]);
    }
    sum.fill(0);
    for (let j = 0; j < taps.length; j++) {
      const line = cache[(first + j) % cache.length], weight = taps[j];
      for (let p = 0; p < stride; p++) sum[p] += line[p] * weight;
    }
    const line = y % buffer.height;
    let offset = line * cols.length * 4;
    for (let p = 0; p < stride; p += 3) {
      buffer.data[offset++] = sum[p];
      buffer.data[offset++] = sum[p + 1];
      buffer.data[offset++] = sum[p + 2];
      buffer.data[offset++] = 255;
    }
    if (line === buffer.height - 1 || y === rows.length - 1) {
      ctx.putImageData(buffer, x0, y0 + y - line, 0, 0, cols.length, line + 1);
      if (performance.now() - lastYield > 32) {
        await new Promise(resolve => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
    }
  }
  strip.width = strip.height = 0;
}
