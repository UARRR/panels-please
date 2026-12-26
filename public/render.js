import { bounds } from "./geometry.js";
// Bounding rectangle of the artwork in slide coordinates, before clipping.
export function artworkRect(source, panel, width, height) {
  const { points, scale, x, y } = panel;
  const [l, t, r, b] = bounds(points);
  const sw = source.naturalWidth || source.width,
    sh = source.naturalHeight || source.height;
  const margin = Math.min(width, height) * 0.04;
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
  return { ...panel, scale: panel.scale * cached.fit };
}
