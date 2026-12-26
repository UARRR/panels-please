import { rect, bounds, clamp } from "./geometry.js";

export function isBox(points) {
  const box = rect(...bounds(points));
  return (
    points.length === 4 &&
    points.every(([x, y]) => box.some(([a, b]) => x === a && y === b))
  );
}
export function resizeBox(box, handle, pos, { shiftKey, altKey } = {}) {
  const [l, t, r, b] = box,
    w = r - l,
    h = b - t;
  const anchor = [
    altKey ? (l + r) / 2 : handle[0] === 0 ? r : l,
    altKey ? (t + b) / 2 : handle[1] === 0 ? b : t,
  ];
  const dims = [w, h],
    factor = altKey ? 2 : 1;
  let size = dims.map((d, k) =>
    handle[k] == null
      ? d
      : Math.max(0.003, (pos[k] - anchor[k]) * (handle[k] ? 1 : -1) * factor),
  );
  const limit = anchor.map((a, k) =>
    handle[k] == null ? 1 : factor * (handle[k] ? 1 - a : a),
  );
  if (shiftKey) {
    const ratio = Math.max(
      ...size.map((d, k) => (handle[k] == null ? 0 : d / dims[k])),
    );
    const scale = Math.min(
      ratio,
      ...dims.map((d, k) =>
        handle[k] == null
          ? Math.min(box[k] + box[k + 2], 2 - box[k] - box[k + 2]) / d
          : limit[k] / d,
      ),
    );
    size = dims.map((d) => scale * d);
  } else size = size.map((d, k) => Math.min(d, limit[k]));
  const start = size.map((d, k) =>
    altKey || handle[k] == null
      ? (box[k] + box[k + 2] - d) / 2
      : anchor[k] - (handle[k] ? 0 : d),
  );
  return [start[0], start[1], start[0] + size[0], start[1] + size[1]].map((v) =>
    clamp(v),
  );
}
// Projection peaks locate ink borders. Valleys between substantial runs
// indicate paper gutters, including on cream scans.
export function features({ data, width: w, height: h }) {
  const paper = [0, 1, 2].map((c) => {
    const samples = [];
    for (let i = 0; i < w; i++) {
      samples.push(data[i * 4 + c], data[((h - 1) * w + i) * 4 + c]);
    }
    for (let i = 0; i < h; i++) {
      samples.push(data[i * w * 4 + c], data[(i * w + w - 1) * 4 + c]);
    }
    return samples.sort((a, b) => a - b)[samples.length >> 1];
  });
  const counts = [new Uint32Array(w), new Uint32Array(h)],
    lines = [new Uint32Array(w), new Uint32Array(h)];
  for (let i = 0; i < w * h; i++) {
    const j = 4 * i,
      x = i % w,
      y = Math.floor(i / w);
    if (
      Math.max(
        Math.abs(data[j] - paper[0]),
        Math.abs(data[j + 1] - paper[1]),
        Math.abs(data[j + 2] - paper[2]),
      ) > 35
    ) {
      counts[0][x]++;
      counts[1][y]++;
    }
    if (data[j] + data[j + 1] + data[j + 2] < 315) {
      lines[0][x]++;
      lines[1][y]++;
    }
  }
  return counts.map((a, k) => {
    const n = a.length,
      span = k ? w : h,
      edges = [0, 1],
      gaps = [];
    let first = -1,
      last = -1;
    for (let i = 0; i < n; i++) {
      if (a[i] > span * 0.008) {
        if (first < 0) first = i;
        if (last >= 0 && i - last >= 3) gaps.push((last + i + 1) / (2 * n));
        last = i;
      }
    }
    if (first >= 0) edges.push(first / n, (last + 1) / n);
    const peaks = Array.from(lines[k].keys())
      .filter((i) => lines[k][i] > span * 0.12)
      .sort((a, b) => lines[k][b] - lines[k][a]);
    for (const i of peaks)
      if (edges.every((v) => Math.abs(v - i / n) > 0.018))
        edges.push((i + 0.5) / n);
    return { edges, gaps };
  });
}
