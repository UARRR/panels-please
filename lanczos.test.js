import test from "node:test";
import assert from "node:assert/strict";
import { weights, horizontal } from "./public/lanczos.js";

function sample(values, width, scale, origin = 0) {
  const pixels = Uint8ClampedArray.from(values.flatMap(x => [x, x, x, 255]));
  const output = new Float32Array(width * 3);
  horizontal(pixels, 0, weights(values.length, 0, width, origin, scale), output);
  return output;
}

test("Lanczos preserves pixel centers at native resolution", () => {
  const pixels = sample([0, 130, 255], 3, 1);
  assert.deepEqual([...pixels].map(Math.round).map(Math.abs), [0,0,0,130,130,130,255,255,255]);
});

test("fractional positioning and clipped kernels preserve constant color", () => {
  const pixels = sample([135, 135, 135], 7, 2.2, 0.3);
  assert.ok(pixels.every(value => Math.abs(value - 135) < 0.001));
});

test("downsampling filters alternating lines and preserves signed lobes", () => {
  const pixels = sample(Array.from({ length: 64 }, (_, i) => (i % 2) * 255), 8, 1/8);
  assert.ok(Math.abs(pixels[12] - 127.5) < 0.01);
  const impulse = sample([0, 0, 0, 255, 0, 0, 0], 14, 2);
  assert.ok(impulse.some(value => value < 0));
});
