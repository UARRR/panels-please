export const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
export const rect = (l, t, r, b) => [
  [l, t],
  [r, t],
  [r, b],
  [l, b],
];
export function bounds(points) {
  const x = points.map((p) => p[0]),
    y = points.map((p) => p[1]);
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
}
export function ordered(polys) {
  const rows = [];
  for (const p of polys
    .map((points) => ({ points, b: bounds(points) }))
    .sort((a, b) => a.b[1] - b.b[1])) {
    const [, t, , b] = p.b,
      row = rows.at(-1);
    if (row && Math.min(b, row.b) - t > 0.4 * Math.min(b - t, row.b - row.t)) {
      row.items.push(p);
      row.b = Math.max(row.b, b);
    } else rows.push({ t, b, items: [p] });
  }
  return rows.flatMap((r) =>
    r.items.sort((a, b) => a.b[0] - b.b[0]).map((x) => x.points),
  );
}
const cross = ([x, y], [a, b], [c, d]) => (a - x) * (d - y) - (b - y) * (c - x);
// The convex hull encloses both outlines and bridges the gutter between them.
export function mergeOutline(a, b) {
  const sorted = [...a, ...b].sort(([x, y], [u, v]) => x - u || y - v);
  function chain(points) {
    const edge = [];
    for (const point of points) {
      while (edge.length >= 2 && cross(edge.at(-2), edge.at(-1), point) <= 0)
        edge.pop();
      edge.push(point);
    }
    return edge.slice(0, -1);
  }
  return [...chain(sorted), ...chain(sorted.reverse())];
}
export function valid(p) {
  if (p.length < 3) return false;
  let area = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.001) return false;
    area += cross([0, 0], a, b);
    for (let j = i + 2; j < p.length; j++) {
      if (!i && j === p.length - 1) continue;
      const c = p[j],
        d = p[(j + 1) % p.length];
      if (
        cross(a, b, c) * cross(a, b, d) <= 0 &&
        cross(c, d, a) * cross(c, d, b) <= 0 &&
        [0, 1].every(
          (k) =>
            Math.max(a[k], b[k]) >= Math.min(c[k], d[k]) &&
            Math.max(c[k], d[k]) >= Math.min(a[k], b[k]),
        )
      )
        return false;
    }
  }
  return Math.abs(area) > 0.00008;
}
