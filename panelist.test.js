import test from "node:test";
import assert from "node:assert/strict";
import { detect } from "./public/detector.js";
import {
  mergeOutline,
  ordered,
  rect,
  valid,
  bounds,
} from "./public/geometry.js";
function fixture(width = 600, height = 800) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  function fill(x, y, w, h, color = [60, 90, 120, 255]) {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) data.set(color, (j * width + i) * 4);
  }
  return { data, width, height, fill };
}
function contains(poly, x, y) {
  let inside = false;
  for (let i = 0; i < poly.length; i++) {
    const [a, b] = poly[i],
      [c, d] = poly[(i + 1) % poly.length];
    if (
      b > y / 800 !== d > y / 800 &&
      x / 600 < a + ((c - a) * (y / 800 - b)) / (d - b)
    )
      inside = !inside;
  }
  return inside;
}

test("blank page has no panels", () => assert.deepEqual(detect(fixture()), []));
test("two upper panels and one wide panel in reading order", () => {
  const f = fixture();
  f.fill(40, 40, 300, 330);
  f.fill(345, 40, 215, 330);
  f.fill(40, 379, 520, 380);
  const p = detect(f).map(bounds);
  assert.equal(p.length, 3);
  assert.ok(p[0][0] < p[1][0] && p[2][1] > p[0][3]);
});
test("framed grid sharing internal borders", () => {
  const f = fixture();
  f.fill(40, 40, 520, 720, [251, 210, 200, 255]);
  for (const x of [40, 300, 560]) f.fill(x, 40, 3, 720);
  for (const y of [40, 400, 760]) f.fill(40, y, 520, 3);
  assert.equal(detect(f).length, 4);
});
test("disjoint open drawings with overlapping bounds", () => {
  const f = fixture();
  f.fill(50, 60, 180, 360);
  f.fill(180, 60, 220, 75);
  f.fill(300, 200, 200, 300);
  const p = detect(f);
  assert.equal(p.length, 2);
  assert.ok(p.every(valid));
  assert.ok(p[0].length > 4);
});
test("row-major grid order and polygon validation", () => {
  const p = [
    rect(0, 0, 0.45, 0.45),
    rect(0.55, 0, 1, 0.45),
    rect(0, 0.55, 0.45, 1),
    rect(0.55, 0.55, 1, 1),
  ];
  assert.deepEqual(ordered([p[3], p[1], p[2], p[0]]), p);
  assert.ok(
    !valid([
      [0, 0],
      [1, 1],
      [0, 1],
      [1, 0],
    ]),
  );
});
test("separate frames take priority over repeated door lines and enclosed lettering", () => {
  const f = fixture();
  const outline = (x, y, w, h) => {
    f.fill(x, y, w, 3);
    f.fill(x, y + h - 3, w, 3);
    f.fill(x, y, 3, h);
    f.fill(x + w - 3, y, 3, h);
  };
  for (const y of [26, 276, 526]) {
    outline(165, y, 268, 246);
    if (y !== 276) {
      f.fill(276, y + 7, 3, 179);
      f.fill(276, y + 207, 3, 39);
    } else {
      outline(205, y + 45, 96, 98);
    }
  }
  const boxes = detect(f).map(bounds);
  assert.equal(boxes.length, 3);
  boxes.forEach(([l, t, r, b], i) => {
    const top = 26 + 250 * i;
    assert.ok(l * 600 <= 165 && r * 600 >= 433);
    assert.ok(t * 800 <= top && b * 800 >= top + 246);
    if (i) assert.ok(t >= boxes[i - 1][3]);
  });
});

import { resizeBox, features, isBox } from "./public/editing.js";
test("corner and edge resizing keep the opposite corner fixed even with Alt", () => {
  const box = [0.25, 0.25, 0.75, 0.75];
  assert.deepEqual(
    resizeBox(box, [1, 1], [0.875, 0.625]),
    [0.25, 0.25, 0.875, 0.625],
  );
  assert.deepEqual(
    resizeBox(box, [0, null], [0.125, 0]),
    [0.125, 0.25, 0.75, 0.75],
  );
  assert.deepEqual(
    resizeBox(box, [1, 1], [0.875, 0.625], { shiftKey: true }),
    [0.25, 0.25, 0.875, 0.875],
  );
  assert.deepEqual(
    resizeBox(box, [0, 0], [0.125, 0.125], { altKey: true }),
    [0.125, 0.125, 0.75, 0.75],
  );
  assert.ok(isBox(rect(...resizeBox(box, [1, 1], [0.8, 0.6]))));
});
test("adding and removing a midpoint switches rectangle resizing automatically", () => {
  const points = rect(0, 0, 1, 1);
  points.splice(1, 0, [0.5, 0]);
  assert.ok(valid(points));
  assert.ok(!isBox(points));
  points.splice(1, 1);
  assert.ok(isBox(points));
});
test("snap targets include outer art edges and centers of empty gutters", () => {
  const f = fixture();
  f.fill(80, 100, 200, 600);
  f.fill(320, 100, 200, 600);
  const [x, y] = features(f);
  assert.ok(x.gaps.includes(0.5));
  assert.ok(x.edges.includes(80 / 600) && y.edges.includes(700 / 800));
});

test("offset scenes keep their own ink when a scan seam spans the lower margin", () => {
  const f = fixture();
  f.fill(150, 25, 280, 275);
  // A wide speech bubble over a narrower drawing on the left.
  f.fill(70, 335, 266, 96);
  f.fill(125, 405, 180, 210);
  f.fill(186, 594, 35, 55);
  // The right scene gets wider below the left drawing.
  f.fill(326, 470, 185, 305);
  f.fill(309, 675, 50, 100);
  f.fill(160, 799, 340, 1);
  const panels = detect(f);
  assert.equal(panels.length, 3);
  for (const [x, y] of [
    [330, 350],
    [295, 520],
    [200, 640],
  ]) {
    assert.ok(contains(panels[1], x, y));
    assert.ok(!contains(panels[2], x, y));
  }
  for (const [x, y] of [
    [330, 480],
    [315, 750],
  ]) {
    assert.ok(contains(panels[2], x, y));
    assert.ok(!contains(panels[1], x, y));
  }
  assert.ok(bounds(panels[2])[3] < 0.99);
});

test("repeated captions and a detached calendar stay with the correct drawings", () => {
  const f = fixture();
  for (const y of [40, 410]) {
    f.fill(90, y, 130, 200);
    f.fill(380, y, 130, 200);
    for (const x of [50, 345]) {
      for (let line = 0; line < 4; line++) {
        f.fill(x, y + 224 + line * 28, 95, 14);
        f.fill(x + 113, y + 224 + line * 28, 98, 14);
      }
    }
  }
  // The calendar sits above the outstretched arm of the lower left figure.
  f.fill(180, 560, 94, 24);
  f.fill(240, 420, 82, 104);
  // Detached glass next to the top right drawing.
  f.fill(524, 174, 38, 53);
  for (const mode of ["auto", "borderless"]) {
    const boxes = detect(f, mode).map(bounds);
    assert.equal(boxes.length, 4);
    for (const [i, [l, t, r, b]] of boxes.entries()) {
      const x = i % 2 ? 345 : 50,
        y = i < 2 ? 40 : 410;
      assert.ok(l * 600 <= x && r * 600 >= x + 211);
      assert.ok(t * 800 <= y && b * 800 >= y + 322);
      if (i < 2) assert.ok(b * 800 < 410);
    }
    assert.ok(boxes[1][2] * 600 >= 562);
    assert.ok(boxes[2][2] * 600 >= 322 && boxes[3][0] * 600 > 322);
  }
});

test("merged outlines bridge gutters and discard interior edges", () => {
  const a = rect(0, 0, 0.4, 1),
    b = rect(0.6, 0, 1, 1);
  assert.deepEqual(mergeOutline(b, a), rect(0, 0, 1, 1));
  assert.deepEqual(mergeOutline(a, a), a);
  const triangle = [
    [0.4, 0],
    [1, 0.5],
    [0.4, 1],
  ];
  assert.deepEqual(mergeOutline(a, triangle), [
    [0, 0],
    [0.4, 0],
    [1, 0.5],
    [0.4, 1],
    [0, 1],
  ]);
});

import { previewWheel, wheelGesture, shouldAdvance, snapSlide } from "./public/carousel.js";
test("Preview ignores ordinary vertical scrolling and zooms only on intent", () => {
  const wheel = { deltaX: 0, deltaY: 24 };
  assert.equal(previewWheel(wheel), null);
  assert.equal(previewWheel({ ...wheel, deltaX: 7 }), null);
  assert.equal(previewWheel({ ...wheel, deltaX: -45 }), "slide");
  assert.equal(previewWheel({ ...wheel, shiftKey: true }), "slide");
  assert.equal(previewWheel({ ...wheel, ctrlKey: true }), "zoom");
  assert.equal(previewWheel({ ...wheel, metaKey: true }), "zoom");
});

test("trackpad momentum advances once and fresh flicks interrupt the tail", () => {
  const wheel = wheelGesture();
  const steps = [3, 9, 16, 36, 49, 41, 33, 26, 18, 14, 9, 5, 3, 2, 1, 1, 1].map(
    (x, i) => wheel(x, i * 8),
  );
  assert.deepEqual(steps.filter(Boolean), [1]);
  assert.equal(wheel(32, 136), 1);
  assert.equal(wheel(-35, 144), -1);
  assert.equal(wheel(-38, 152), 0);
  // A short pause in a still-strong momentum tail must stay latched.
  assert.equal(wheel(-32, 230), 0);
  assert.equal(wheel(-32, 410), -1);
});
test("small accidental movement is ignored, including after a pause", () => {
  const wheel = wheelGesture();
  assert.equal(wheel(12, 0), 0);
  assert.equal(wheel(13, 100), 0);
  assert.equal(wheel(11, 110), 1);
});

test("momentum bumps and delayed small events do not skip slides", () => {
  const wheel = wheelGesture();
  const events = [
    [0, 26],
    [10, 56],
    [20, 20],
    [30, 35],
    [40, 15],
    [50, 8],
    [60, 14],
    [80, 4],
    [90, -1],
    [100, 4],
    [110, 9],
    [120, 8],
    [195, 5],
    [210, 4],
    [220, 5],
    [230, 4],
    [240, 6],
  ];
  assert.deepEqual(events.map(([t, d]) => wheel(d, t)).filter(Boolean), [1]);
  assert.equal(wheel(33, 255), 1);
});
test("slide centering uses screen pixels, with independent axes and an override", () => {
  assert.deepEqual(snapSlide(0.01, -0.01, 400, 600), [0, -0.01]);
  assert.deepEqual(snapSlide(-0.01, 0.01, 600, 400), [-0.01, 0]);
  assert.deepEqual(snapSlide(0.01, 0.01, 300, 300, true), [0.01, 0.01]);
});

test("a brief reversal cannot re-arm a single trackpad swipe", () => {
  const wheel = wheelGesture();
  const events = [32, 41, 20, -7, 14, 13, 9, 4, 1, -9, -18];
  assert.deepEqual(
    events.map((d, i) => wheel(d, i * 10)).filter(Boolean),
    [1, -1],
  );
});

test("staggered captions and enclosed lettering stay with their own scenes", () => {
  const f = fixture();
  // A wide last line connected to the left illustration reaches into the
  // neighboring crop, but stops before its watercolor.
  f.fill(30, 65, 215, 222);
  f.fill(75, 285, 210, 22);
  f.fill(300, 30, 235, 280);
  f.fill(262, 110, 40, 32);
  // A disconnected block of lettering inside the upper right bubble.
  f.fill(320, 48, 195, 82, [255, 255, 255]);
  f.fill(331, 56, 170, 60);
  // Its caption is closer to the next drawing than the one above.
  f.fill(314, 325, 200, 15);
  f.fill(298, 349, 252, 18);
  f.fill(30, 340, 245, 280);
  f.fill(310, 375, 242, 285);
  f.fill(40, 634, 215, 18);
  f.fill(40, 660, 210, 17);
  // One big detached text block.
  f.fill(320, 670, 222, 87);
  for (const mode of ["auto", "borderless"]) {
    const panels = detect(f, mode);
    assert.equal(panels.length, 4);
    assert.ok(panels.every(valid));
    const boxes = panels.map(bounds);
    assert.ok(boxes[0][2] * 600 >= 285);
    assert.ok(boxes[1][3] * 800 >= 367 && boxes[1][3] * 800 < 375);
    assert.ok(boxes[2][3] * 800 >= 677);
    assert.ok(boxes[3][1] * 800 > 367 && boxes[3][3] * 800 >= 757);
    assert.ok(contains(panels[0], 280, 295));
    assert.ok(!contains(panels[1], 280, 295));
    assert.ok(contains(panels[1], 270, 125));
    assert.ok(contains(panels[1], 335, 355));
    assert.ok(contains(panels[3], 450, 740));
  }
});

test("enclosed lettering stays in its scene without repeated captions, framed insets survive", () => {
  function scene(frame) {
    const f = fixture();
    f.fill(80, 60, 440, 615);
    f.fill(115, 90, 365, 220, [255, 255, 255]);
    for (let x = 165; x < 425; x += 32)
      for (let y = 145; y < 249; y += 36) f.fill(x, y, 25, 30);
    if (frame) {
      for (const y of [136, 249]) f.fill(155, y, 310, 5);
      for (const x of [155, 460]) f.fill(x, 136, 5, 118);
    }
    return f;
  }
  for (const mode of ["auto", "borderless"]) {
    const panels = detect(scene(false), mode);
    assert.equal(panels.length, 1);
    assert.ok(contains(panels[0], 250, 165));
  }
  assert.equal(detect(scene(true), "borderless").length, 2);
});

test("subway page keeps the heading, detached bubble and staggered captions with their scenes", () => {
  // 2026-11-14 layout. The heading is near the bubble but far from the figures.
  const f = fixture();
  f.fill(150, 54, 185, 34);
  f.fill(205, 118, 125, 70);
  f.fill(214, 126, 107, 54, [255, 255, 255]);
  f.fill(84, 144, 99, 240);
  f.fill(165, 230, 330, 154);
  f.fill(360, 112, 82, 106, [235, 231, 220, 255]);
  f.fill(359, 110, 63, 97, [255, 255, 255, 255]);
  f.fill(120, 395, 270, 15);
  f.fill(165, 419, 154, 12);

  // The left wash sticks out near the top, the right plate near the bottom.
  f.fill(36, 449, 194, 160);
  f.fill(225, 470, 38, 17);
  f.fill(56, 618, 164, 74);
  f.fill(282, 449, 290, 234);
  f.fill(428, 420, 120, 44);
  f.fill(255, 619, 55, 20);
  f.fill(268, 695, 281, 33);

  for (const mode of ["auto", "borderless"]) {
    const panels = detect(f, mode);
    assert.equal(panels.length, 3);
    assert.ok(panels.every(valid));
    const [subway, sale, dinner] = panels;
    assert.ok(contains(subway, 151, 55) && contains(subway, 206, 120));
    assert.ok(contains(subway, 435, 115) && contains(subway, 300, 425));
    assert.ok(!contains(dinner, 300, 425) && !contains(subway, 450, 425));
    assert.ok(contains(sale, 260, 475) && !contains(dinner, 260, 475));
    assert.ok(contains(sale, 150, 685) && !contains(sale, 257, 625));
    assert.ok(contains(dinner, 257, 625) && contains(dinner, 540, 722));
  }
});

test("a loose two-line heading stays with the single illustration", () => {
  const page = fixture();
  for (const y of [65, 92])
    for (const x of [140, 215, 310, 390]) page.fill(x, y, 56, 16);
  page.fill(65, 181, 470, 560);
  const panels = detect(page);
  assert.equal(panels.length, 1);
  assert.ok(contains(panels[0], 150, 70));
});

test("a loose speech balloon belongs to the figure below it", () => {
  const page = fixture();
  page.fill(80, 40, 440, 290);
  // Rounded shoulders and a tail distinguish this balloon from an inset.
  page.fill(212, 364, 125, 3);
  page.fill(212, 429, 125, 3);
  page.fill(210, 365, 3, 66);
  page.fill(336, 365, 3, 66);
  page.fill(267, 430, 3, 18);
  for (let x = 235; x < 322; x += 17) page.fill(x, 390, 10, 19);
  page.fill(76, 459, 450, 265);
  const panels = detect(page);
  assert.equal(panels.length, 2);
  assert.ok(contains(panels[1], 230, 365));
  assert.ok(!contains(panels[0], 230, 365));
});

test("framed tiles above a borderless scene retain independent outlines", () => {
  const page = fixture();
  for (const x of [40, 303])
    for (const y of [32, 245]) {
      page.fill(x, y, 260, 210, [241, 214, 178, 255]);
      for (const dy of [0, 207]) page.fill(x, y + dy, 260, 3);
      for (const dx of [0, 257]) page.fill(x + dx, y, 3, 210);
    }
  // Light wash crosses the thin gutters, connecting the tiles.
  page.fill(300, 65, 3, 320, [241, 214, 178, 255]);
  page.fill(75, 242, 410, 3, [241, 214, 178, 255]);
  page.fill(100, 510, 400, 200);
  page.fill(182, 700, 245, 65);
  const panels = detect(page);
  assert.equal(panels.length, 5);
  for (const [i, [x, y]] of [
    [70, 50],
    [450, 50],
    [70, 290],
    [450, 290],
    [200, 600],
  ].entries()) {
    assert.ok(contains(panels[i], x, y));
    assert.equal(panels.filter((p) => contains(p, x, y)).length, 1);
  }
});

test("a staggered gutter in the second row can recover a fourth illustration", () => {
  const page = fixture();
  page.fill(40, 40, 246, 320);
  page.fill(320, 40, 245, 320);
  // The gutter steps sideways, leaving no clean column.
  page.fill(40, 410, 246, 155);
  page.fill(40, 565, 235, 165);
  page.fill(293, 410, 272, 162);
  page.fill(282, 572, 283, 158);
  const panels = detect(page);
  assert.equal(panels.length, 4);
  assert.ok(contains(panels[2], 100, 615));
  assert.ok(contains(panels[3], 500, 615));
});

import { artworkRect, opticalFit } from "./public/render.js";

test("slide placement keeps the polygon aspect ratio through margin, scale and pan", () => {
  const page = { naturalWidth: 1600, naturalHeight: 2000 };
  const panel = {
    points: [
      [0.25, 0.25],
      [0.75, 0.25],
      [0.5, 0.75],
    ],
    scale: 125,
    x: 0.125,
    y: -0.125,
  };
  // The 4% inset leaves 736px across before the 125% zoom.
  const box = artworkRect(page, panel, 800, 1200);
  const expected = { x: 40, y: -125, width: 920, height: 1150, k: 1.15 };
  for (const [key, value] of Object.entries(expected))
    assert.ok(Math.abs(box[key] - value) < 1e-9, key);
});

test("an uneven swipe with stalls and momentum rebounds advances only once", () => {
  for (const sign of [-1, 1]) {
    const wheel = wheelGesture();
    const events = [
      [0, 10],
      [9, 25],
      [24, 80],
      [103, 48],
      [117, 8],
      [130, 18],
      [144, 26],
      [160, 3],
      [175, 17],
      [190, 20],
      [210, 8],
      [220, 5],
      [240, 3],
      [258, 2],
      [275, 13],
      [285, 14],
    ];
    assert.deepEqual(
      events.map(([t, d]) => wheel(sign * d, t)).filter(Boolean),
      [sign],
    );
    assert.equal(wheel(sign * 45, 480), sign);
  }
});

test("a second flick can accelerate out of a quiet trackpad tail", () => {
  const wheel = wheelGesture();
  const events = [32, 54, 35, 18, 12, 8, 4, 3, 1, 1, 4, 8, 14, 26, 42, 28];
  assert.deepEqual(
    events.map((d, i) => wheel(d, i * 12)).filter(Boolean),
    [1, 1],
  );
});

test("touch and trackpad releases share flick and distance thresholds", () => {
  for (const sign of [-1, 1]) {
    assert.equal(shouldAdvance(sign * 15, 500, 60), false);
    assert.equal(shouldAdvance(sign * 52, 500, 100), true);
    assert.equal(shouldAdvance(sign * 52, 500, 450), false);
    assert.equal(shouldAdvance(sign * 130, 500, 450), true);
  }
});

test("rapid swipes re-arm after a quiet tail or short gap without counting a stall", () => {
  for (const sign of [-1, 1]) {
    const wheel = wheelGesture();
    const events = [
      [0, 35],
      [10, 56],
      [88, 32],
      [94, 5],
      [101, 3],
      [108, 1],
      [115, 36],
      [126, 42],
      [248, 33],
    ];
    assert.deepEqual(
      events.map(([t, d]) => wheel(sign * d, t)).filter(Boolean),
      [sign, sign, sign],
    );
  }
});

import { shareSlides } from "./public/share.js";

test("share slides as separate images in reading order", async () => {
  const files = [{ name: "01.png" }, { name: "02.png" }];
  let shared;
  const device = {
    canShare: (data) => data.files === files,
    share: async (data) => {
      shared = data.files;
    },
  };
  assert.equal(await shareSlides(files, device), "shared");
  assert.deepEqual(shared, files);
});

test("canceling the share sheet never starts a download", async () => {
  const device = {
    canShare: () => true,
    share: async () => {
      throw new DOMException("Canceled", "AbortError");
    },
  };
  assert.equal(await shareSlides([], device), "cancelled");
});

test("unsupported or blocked shares fall back to download", async () => {
  assert.equal(await shareSlides([], { canShare: () => false }), "unsupported");
  assert.equal(
    await shareSlides([], {
      canShare: () => true,
      share: async () => {
        throw new DOMException("Blocked", "NotAllowedError");
      },
    }),
    "unsupported",
  );
});

test("adaptive fit gives the taller dip-pen panel more whitespace", () => {
  function sample(w, h) {
    const page = fixture(300, 400);
    page.fill(15, 15, w, h, [225, 230, 220]);
    page.fill(15, 15, w, Math.round(h * 0.135));
    return opticalFit(page);
  }
  assert.ok(Math.abs(sample(270, 300) - 0.89) < 0.01);
  assert.ok(Math.abs(sample(252, 368) - 0.78) < 0.01);
});

test("optical fit respects empty paper, existing padding and faint watercolor", () => {
  const page = fixture(300, 400);
  assert.equal(opticalFit(page), 1);
  page.fill(80, 90, 140, 220);
  page.fill(1, 1, 1, 1);
  page.fill(299, 399, 1, 1);
  assert.equal(opticalFit(page), 1);
  page.fill(15, 30, 270, 340, [230, 240, 250]);
  const pale = opticalFit(page);
  assert.ok(pale < 1);
  page.fill(15, 30, 270, 340);
  assert.ok(opticalFit(page) < pale);
});

test("manual zoom scales the fitted artwork around the same center", () => {
  const page = { width: 800, height: 1200 };
  const p = { points: rect(0, 0, 1, 1), x: 0.1, y: -0.1, scale: 80 };
  const fit = artworkRect(page, p, 800, 1200);
  const zoom = artworkRect(page, { ...p, scale: p.scale * 1.5 }, 800, 1200);
  assert.equal(zoom.width, fit.width * 1.5);
  assert.equal(zoom.x + zoom.width / 2, 480);
  assert.equal(zoom.y + zoom.height / 2, 480);
});

test("detection worker accepts both wrapped and direct page pixels", async (t) => {
  const page = fixture();
  page.fill(40, 40, 300, 330);
  page.fill(345, 40, 215, 330);
  page.fill(40, 379, 520, 380);
  const { data, width, height } = page;
  const image = { data, width, height };
  const expected = detect(image);
  assert.equal(expected.length, 3);

  const replies = [];
  const previous = globalThis.self;
  globalThis.self = { postMessage: (result) => replies.push(result) };
  t.after(() => {
    if (previous === undefined) delete globalThis.self;
    else globalThis.self = previous;
  });
  await import("./public/worker.js");
  self.onmessage({ data: { image, mode: "auto" } });
  self.onmessage({ data: image });
  assert.deepEqual(replies, [expected, expected]);
});

test("offset balloons keep enclosed words with their speaker, not the first overlapping box", () => {
  const page = fixture();
  page.fill(55, 40, 350, 110);
  page.fill(55, 140, 235, 230);
  page.fill(55, 360, 190, 65);
  page.fill(320, 220, 230, 370);
  page.fill(340, 235, 180, 90, [255, 255, 255]);
  page.fill(362, 250, 55, 22); // MUCH, straddling the previous scene's bounds
  page.fill(170, 490, 180, 120);
  const panels = detect(page);
  assert.equal(panels.length, 2);
  assert.ok(panels.every(valid));
  for (const [x, y, owner] of [
    [400, 100, 0],
    [280, 300, 0],
    [365, 255, 1],
    [415, 255, 1],
    [330, 290, 1],
    [175, 500, 1],
  ]) {
    assert.ok(contains(panels[owner], x, y));
    assert.ok(!contains(panels[1 - owner], x, y));
  }
});

test("polygon edges follow a gutter that reverses direction several times", () => {
  const page = fixture();
  const left = [
    [50, 40, 400, 130],
    [50, 170, 210, 90],
    [50, 260, 290, 70],
    [50, 330, 195, 70],
    [50, 400, 270, 90],
  ];
  const right = [
    [285, 200, 265, 45],
    [365, 245, 185, 100],
    [270, 345, 280, 40],
    [345, 385, 205, 125],
    [200, 510, 350, 190],
  ];
  for (const block of [...left, ...right]) page.fill(...block);
  const panels = detect(page);
  assert.equal(panels.length, 2);
  assert.ok(panels.every((p) => valid(p) && p.length >= 10));
  for (const [owner, blocks] of [left, right].entries())
    for (const [x, y, w, h] of blocks)
      for (const px of [x + 0.5, x + w - 0.5])
        for (const py of [y + 0.5, y + h - 0.5]) {
          assert.ok(contains(panels[owner], px, py));
          assert.ok(!contains(panels[1 - owner], px, py));
        }
});

test("a narrow drawing can enter the middle of a wider scene from above", () => {
  const page = fixture();
  page.fill(200, 30, 180, 320);
  page.fill(40, 270, 120, 330);
  page.fill(420, 270, 130, 330);
  page.fill(40, 380, 510, 220);
  const panels = detect(page);
  assert.equal(panels.length, 2);
  assert.ok(panels.every(valid));
  assert.ok(contains(panels[0], 300, 330));
  assert.ok(!contains(panels[1], 300, 330));
  for (const x of [70, 490]) assert.ok(contains(panels[1], x, 290));
});

test("slanted parallel frames keep both sides of a narrow white gutter separate", () => {
  const page = fixture();
  for (let y = 80; y < 720; y++) {
    const x = 290 + Math.floor((y - 80) / 32);
    for (const [left, right] of [[40, x], [x + 7, 560]]) {
      if (y < 83 || y >= 717) page.fill(left, y, right - left, 1);
      else {
        page.fill(left, y, 3, 1);
        page.fill(right - 3, y, 3, 1);
      }
    }
  }
  const panels = detect(page);
  assert.equal(panels.length, 2);
  assert.ok(panels.every(valid));
  for (const y of [92, 400, 710]) {
    const x = 290 + Math.floor((y - 80) / 32);
    assert.deepEqual(panels.map(p => contains(p, x - 1, y)), [true, false]);
    assert.deepEqual(panels.map(p => contains(p, x + 8, y)), [false, true]);
  }
});

test("an offset balloon just past the left edge stays with a tall illustration", () => {
  const page = fixture();
  page.fill(210, 80, 320, 620);
  page.fill(80, 380, 150, 100);
  for (let i = 0; i < 360; i++) {
    const angle = i * Math.PI / 180;
    page.fill(Math.round(119 + 55 * Math.cos(angle)), Math.round(300 + 30 * Math.sin(angle)), 3, 3);
  }
  page.fill(142, 328, 3, 14);
  for (let x = 95; x < 145; x += 14) page.fill(x, 295, 6, 12);
  const panels = detect(page);
  assert.equal(panels.length, 1);
  assert.ok(contains(panels[0], 66, 300));
});

test("slide padding uses the short edge without moving the artwork center", () => {
  const page = { width: 800, height: 800 };
  const panel = { points: rect(0, 0, 1, 1), x: 0.1, y: -0.1, scale: 75 };
  for (const [w, h] of [[800, 1200], [1200, 800]]) {
    const box = (padding) => artworkRect(page, { ...panel, padding }, w, h);
    assert.deepEqual(box(undefined), box(4));
    assert.equal(box(0).width, 600);
    assert.equal(box(10).width, 480);
    assert.equal(box(10).x + 240, w * 0.6);
    assert.equal(box(10).y + 240, h * 0.4);
  }
});

test("imported layouts preserve global padding including zero and accept legacy files", async () => {
  const { readLayout } = await import("./public/layout.js");
  const layout = { width: 800, height: 900, panels: [{ points: rect(0, 0, 1, 1) }] };
  const read = (padding) => readLayout({ ...layout, padding }, 800, 900);
  assert.equal(read(undefined).padding, undefined);
  for (const value of [0, 8, 24]) assert.equal(read(value).padding, value);
  for (const value of [-1, 25, 1.5, "8", null]) assert.throws(() => read(value), /padding/);
});
