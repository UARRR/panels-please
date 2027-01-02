import { valid } from "./geometry.js";
export const ratios = [
  "3:4",
  "4:5",
  "1:1",
  "9:16",
  "4:3",
  "2:3",
  "3:2",
  "16:9",
];

// Named ratios use the standard export width. A custom browser size
// stores both pixel dimensions so the same layout can be reopened.
export function slideSize(ratio) {
  if (typeof ratio === "string" && /^\d{1,4}:\d{1,4}$/.test(ratio)) {
    const [width, height] = ratio.split(":").map(Number);
    if (ratios.includes(ratio))
      return { width: 2160, height: Math.round((2160 * height) / width) };
    if ([width, height].every((n) => n >= 64 && n <= 4096))
      return { width, height };
  }
  throw Error("Unsupported layout ratio");
}

function number(value, min, max, key) {
  if (!Number.isFinite(value) || value < min || value > max)
    throw Error(key + " must be between " + min + " and " + max);
  return value;
}

export function checkedPanels(rows) {
  if (!Array.isArray(rows)) throw Error("Expected a layout with panels.");
  if (rows.length > 100) throw Error("Use up to 100 panels.");
  return rows.map((row, i) => {
    const { points, scale = 100, x = 0, y = 0 } = row ?? {};
    if (
      !Array.isArray(points) ||
      points.length > 2048 ||
      !points.every(
        (p) =>
          Array.isArray(p) &&
          p.length === 2 &&
          p.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
      ) ||
      !valid(points)
    )
      throw Error("Invalid polygon for panel " + (i + 1));
    if (
      Object.keys(row).some((k) => !["points", "scale", "x", "y"].includes(k))
    )
      throw Error("Unknown field on panel " + (i + 1));
    return {
      points,
      scale: number(scale, 1, 500, "scale"),
      x: number(x, -0.5, 0.5, "x"),
      y: number(y, -0.5, 0.5, "y"),
    };
  });
}

export const maxPadding = 24;
export function checkedPadding(value) {
  if (!Number.isInteger(value) || value < 0 || value > maxPadding)
    throw Error("Slide padding must be a whole percentage from 0 to " + maxPadding);
  return value;
}

export function readLayout(layout, width, height) {
  if (layout?.width !== width || layout.height !== height)
    throw Error("Layout dimensions differ from the processed image.");
  const ratio = layout.ratio ?? "3:4";
  slideSize(ratio);
  const result = { width, height, ratio, panels: checkedPanels(layout.panels) };
  if (layout.padding !== undefined) result.padding = checkedPadding(layout.padding);
  return result;
}
