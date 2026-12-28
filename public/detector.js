import { bounds, ordered, rect, clamp, valid, mergeOutline } from "./geometry.js";

// Work on a reduced page. All returned outlines are fractions of the original.
export function detect({ data, width: w, height: h }, mode = "auto") {
  const n = w * h,
    s = Math.min(w, h),
    gray = new Uint8Array(n),
    chroma = new Uint8Array(n),
    ink = new Uint8Array(n);
  const rim = [],
    sat = [];
  for (let i = 0; i < n; i++) {
    const j = i * 4,
      r = data[j],
      g = data[j + 1],
      b = data[j + 2];
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    chroma[i] = Math.max(r, g, b) - Math.min(r, g, b);
    if (
      i % w < s * 0.028 ||
      i % w > w - s * 0.028 ||
      i < w * s * 0.028 ||
      i > n - w * s * 0.028
    ) {
      rim.push(gray[i]);
      sat.push(chroma[i]);
    }
  }
  const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
  const paper = median(rim),
    color = median(sat);
  // On cleaned white pages the feathered edges of watercolor can be
  // much lighter than the variation on a raw paper scan.
  const clean = paper >= 252 && rim[Math.floor(rim.length * 0.05)] >= 248;
  for (let i = 0; i < n; i++)
    ink[i] = +(
      Math.abs(gray[i] - paper) > (clean ? 12 : 31) ||
      chroma[i] > color + (clean ? 10 : 34)
    );
  // Ignore the black scanner lid outside the page and binding shadows.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (
        (y > h * 0.965 || y < h * 0.015 || x < w * 0.015 || x > w * 0.985) &&
        gray[y * w + x] < 55
      )
        ink[y * w + x] = 0;
    }
  const normal = (p) => p.map(([x, y]) => [clamp(x / w), clamp(y / h)]);
  const framed = mode === "auto" && isolatedFrames(gray, w, h, paper);
  function frameOutlines(frames) {
    const pad = Math.ceil(s * 0.003);
    return frames.map(({ l, t, r, b, outline }) => {
      if (outline) return normal(outline);
      // Share narrow gaps without letting padding pick up a neighboring frame.
      let left = l - pad,
        top = t - pad,
        right = r + pad,
        bottom = b + pad;
      for (const q of frames) {
        if (q.l < r && q.r > l) {
          if (q.b <= t) top = Math.max(top, (t + q.b) / 2);
          if (q.t >= b) bottom = Math.min(bottom, (b + q.t) / 2);
        }
        if (q.t < b && q.b > t) {
          if (q.r <= l) left = Math.max(left, (l + q.r) / 2);
          if (q.l >= r) right = Math.min(right, (r + q.l) / 2);
        }
      }
      return normal(rect(left, top, right, bottom));
    });
  }
  if (framed?.complete) return ordered(frameOutlines(framed.frames));
  // Thin dark ridges can separate two touching washes on scanned paper.
  function lines(vertical) {
    const count = vertical ? w : h,
      len = vertical ? h : w,
      step = vertical ? 1 : w,
      stride = vertical ? w : 1;
    const d = Math.max(2, Math.round(s * 0.006)),
      peaks = [];
    for (let a = d; a < count - d; a++) {
      let hits = 0;
      for (let b = 0; b < len; b++) {
        let i = a * step + b * stride;
        if (
          gray[i] < paper - 38 &&
          gray[i] + 23 < Math.min(gray[i - d * step], gray[i + d * step])
        )
          hits++;
      }
      if (hits > len * (mode === "frames" ? 0.09 : 0.115))
        peaks.push([a, hits]);
    }
    if (mode === "auto" && !peaks.some((p) => p[1] > len * 0.195)) return [];
    const chosen = [];
    for (const [a, hits] of peaks.sort((a, b) => b[1] - a[1]))
      if (
        hits >= peaks[0][1] * (mode === "frames" ? 0.33 : 0.46) &&
        chosen.every((x) => Math.abs(a - x) > count * 0.075)
      )
        chosen.push(a);
    return chosen.sort((a, b) => a - b);
  }
  // Score the four sides of candidate frames independently. A divider may
  // stop at the middle of a page (e.g. one wide panel above two small ones).
  const xs = lines(true),
    ys = lines(false);
  if (
    !framed &&
    (mode === "frames" || mode === "auto") &&
    xs.length >= 2 &&
    ys.length >= 2
  ) {
    const scores = new Map();
    function score(a, start, end, step, stride) {
      const key = [a, start, end, step].join(",");
      if (scores.has(key)) return scores.get(key);
      let hits = 0,
        gap = 0,
        longest = 0;
      const radius = Math.max(2, Math.round(s * 0.009));
      for (let i = start; i < end; i++) {
        let found = false;
        for (let k = -radius; k <= radius; k++) {
          const j = (a + k) * step + i * stride;
          if (
            gray[j] < paper - 36 &&
            gray[j] + 18 <
              Math.min(gray[j - radius * step], gray[j + radius * step])
          ) {
            found = true;
            break;
          }
        }
        if (found) {
          hits++;
          gap = 0;
        } else longest = Math.max(longest, ++gap);
      }
      const value = (hits - longest * 0.6) / (end - start);
      scores.set(key, value);
      return value;
    }
    const candidates = [];
    for (const l of xs)
      for (const r of xs)
        for (const t of ys)
          for (const b of ys) {
            if (r - l < s * 0.14 || b - t < s * 0.13) continue;
            const sides = [
              score(l, t, b, 1, w),
              score(r, t, b, 1, w),
              score(t, l, r, w, 1),
              score(b, l, r, w, 1),
            ];
            const avg = sides.reduce((a, b) => a + b) / 4;
            if (
              (sides.filter((x) => x > 0.88).length >= 3 &&
                [l === xs[0], r === xs.at(-1), t === ys[0], b === ys.at(-1)][
                  sides.indexOf(Math.min(...sides))
                ]) ||
              (Math.min(...sides) > (mode === "frames" ? 0.26 : 0.42) &&
                avg > (mode === "frames" ? 0.48 : 0.62))
            )
              candidates.push({ l, t, r, b, area: (r - l) * (b - t), avg });
          }
    const chosen = [];
    for (const p of candidates.sort((a, b) => a.area - b.area)) {
      if (!chosen.some((q) => q.l < p.r && q.r > p.l && q.t < p.b && q.b > p.t))
        chosen.push(p);
    }
    if (
      chosen.length >= 2 &&
      (mode === "frames" ||
        chosen.reduce((a, p) => a + p.area, 0) >
          0.74 * (xs.at(-1) - xs[0]) * (ys.at(-1) - ys[0])) &&
      (mode === "frames" || chosen.reduce((a, p) => a + p.area, 0) > n * 0.155)
    ) {
      return ordered(
        chosen.map(({ l, t, r, b }) =>
          normal(rect(l - 4, t - 4, r + 4, b + 4)),
        ),
      );
    }
  }
  // Grow ink using a summed-area table, then restore straight gutters.
  const radius = Math.max(
    1,
    Math.round(s * ({ less: 0.016, more: 0.003 }[mode] || 0.006)),
  );
  const m = w + 1,
    sum = new Uint32Array(m * (h + 1)),
    mask = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += ink[y * w + x];
      sum[(y + 1) * m + x + 1] = sum[y * m + x + 1] + row;
    }
  }
  const total = (l, t, r, b) =>
    sum[b * m + r] - sum[b * m + l] - sum[t * m + r] + sum[t * m + l];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      mask[y * w + x] = +(
        total(
          Math.max(0, x - radius),
          Math.max(0, y - radius),
          Math.min(w, x + radius + 1),
          Math.min(h, y + radius + 1),
        ) > 0
      );
  function cut(l, t, r, b, depth = 0) {
    if (depth > 10 || Math.min(r - l, b - t) < s * 0.1) return;
    for (const vertical of [false, true]) {
      const a = vertical ? l : t,
        end = vertical ? r : b,
        span = vertical ? b - t : r - l;
      let start = a,
        best = 0,
        mid;
      for (let i = a; i < end; i++) {
        const amount = vertical ? total(i, t, i + 1, b) : total(l, i, r, i + 1);
        if (amount > span * 0.007) {
          if (
            start - a > s * 0.065 &&
            end - i > s * 0.065 &&
            i - start > best &&
            i - start >= Math.max(1, Math.floor(s * 0.0025))
          ) {
            best = i - start;
            mid = Math.floor((i + start) / 2);
          }
          start = i + 1;
        }
      }
      if (!best) continue;
      if (vertical) {
        for (let y = t; y < b; y++) mask[y * w + mid] = 0;
        cut(l, t, mid, b, depth + 1);
        cut(mid + 1, t, r, b, depth + 1);
      } else {
        mask.fill(0, mid * w + l, mid * w + r);
        cut(l, t, r, mid, depth + 1);
        cut(l, mid + 1, r, b, depth + 1);
      }
      return;
    }
  }
  if (mode !== "less") cut(0, 0, w, h);
  const queue = new Int32Array(n),
    pieces = [];
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    let head = 0,
      tail = 0,
      l = w,
      r = 0,
      t = h,
      b = 0,
      count = 0;
    function push(k) {
      if (mask[k]) {
        mask[k] = 0;
        queue[tail++] = k;
      }
    }
    push(i);
    while (head < tail) {
      const k = queue[head++],
        x = k % w,
        y = Math.floor(k / w);
      if (ink[k]) {
        l = Math.min(l, x);
        r = Math.max(r, x + 1);
        t = Math.min(t, y);
        b = Math.max(b, y + 1);
        count++;
      }
      if (x) push(k - 1);
      if (x + 1 < w) push(k + 1);
      push(k - w);
      push(k + w);
    }
    if (count > 2) {
      // Keep ink ownership through grouping. Dilation is only for finding
      // connected pieces and must never enlarge the pixels we crop around.
      const pixels = new Int32Array(count);
      let index = 0;
      for (let j = 0; j < tail; j++)
        if (ink[queue[j]]) pixels[index++] = queue[j];
      pieces.push({ l, t, r, b, count, area: tail, parts: [pixels] });
    }
  }
  const min = mode === "more" ? 0.003 : mode === "less" ? 0.022 : 0.008;
  const large = [],
    small = [];
  for (const p of pieces) {
    const width = p.r - p.l,
      height = p.b - p.t;
    if (
      // Scattered paper texture can form a wide but nearly empty island
      // after dilation. Even a single pen stroke has much higher coverage.
      p.count < width * height * 0.012 ||
      // A scanner seam can be shorter than the page and close enough to
      // a drawing to be mistaken for a loose pen stroke.
      ((p.t <= 1 || p.b >= h - 1) &&
        height <= Math.max(3, h * 0.005) &&
        width > w * 0.2) ||
      ((p.l <= 1 || p.r >= w - 1) &&
        width <= Math.max(3, w * 0.005) &&
        height > h * 0.2) ||
      (p.b > h * 0.98 && height < h * 0.14 && width > w * 0.6) ||
      (height > h * 0.54 &&
        width < w * 0.1 &&
        (p.l < w * 0.06 || p.r > w * 0.94))
    )
      continue;
    (width > s * 0.07 &&
    height > s * 0.095 &&
    width * height > min * n &&
    p.area > min * n * 0.28
      ? large
      : small
    ).push(p);
  }
  if (large.length > 100) return [];
  // Dilation can join several lines of lettering into a panel-sized island.
  // Resolve these before layout matching, even on pages with no captions.
  for (const p of large.slice()) {
    const parent = large.find(
      (q) =>
        q.l < p.l &&
        q.t < p.t &&
        q.r > p.r &&
        q.b > p.b &&
        p.count < q.count &&
        surrounds(q, p, w),
    );
    if (parent && lettering(p, w, mask, queue)) {
      attach(parent, p);
      large.splice(large.indexOf(p), 1);
    }
  }
  let grouped;
  if (mode === "auto" || mode === "borderless") {
    const maxInk = Math.max(...large.map((p) => p.count));
    const drawings = large.filter((p) => p.count >= maxInk * 0.32);
    if (drawings.length >= 2) {
      const groups = captionLayout(drawings, large, small, w, h);
      if (groups)
        return ordered(
          groups.map(({ l, t, r, b }) => {
            const pad = Math.ceil(s * 0.005);
            return normal(rect(l - pad, t - pad, r + pad, b + pad));
          }),
        );
      grouped = staggeredCaptions(drawings, large, small, w, h);
    }
  }
  if (!grouped) {
    if (mode === "auto" || mode === "borderless")
      joinAnnotations(large, small, w, h, mask, queue);
    // Attach lettering, small bubbles and marks to the nearest scene.
    for (const p of small.sort((a, b) => b.count - a.count)) {
      if (p.count <= Math.max(3, n * 0.000045)) continue;
      const i = nearest(p, large, s * 0.095, w);
      if (i != null) attach(large[i], p);
    }
  }
  const scenes = grouped ?? large;
  if (mode === "auto" && scenes.length === 3 && !framed) {
    const grid = retryNarrowGutter(scenes, { data, width: w, height: h });
    if (grid) return grid;
  }
  // Overlapping bounds do not imply overlapping artwork. Cut away only
  // the neighbor's actual ink in each corner, with a small safety margin.
  const pad = Math.ceil(s * 0.005);
  return ordered(
    scenes.flatMap((p) => {
      // A framed strip can share the page with an unframed scene. Only
      // split a merged region when frames account for almost all of it.
      if (framed) {
        const tiles = framed.frames.filter(
          (f) =>
            f.l >= p.l - pad &&
            f.r <= p.r + pad &&
            f.t >= p.t - pad &&
            f.b <= p.b + pad,
        );
        if (
          tiles.length >= 2 &&
          tiles.reduce((area, f) => area + (f.r - f.l) * (f.b - f.t), 0) >
            0.88 * (p.r - p.l) * (p.b - p.t) &&
          Math.min(...tiles.map((f) => f.l)) - p.l <= 2 * pad &&
          Math.min(...tiles.map((f) => f.t)) - p.t <= 2 * pad &&
          p.r - Math.max(...tiles.map((f) => f.r)) <= 2 * pad &&
          p.b - Math.max(...tiles.map((f) => f.b)) <= 2 * pad
        )
          return frameOutlines(tiles);
      }
      const box = rect(p.l - pad, p.t - pad, p.r + pad, p.b + pad);
      const corners = box.map((v) => [v]);
      const sides = [];
      for (const q of scenes) {
        if (
          p === q ||
          q.r <= p.l - pad ||
          q.l >= p.r + pad ||
          q.b <= p.t - pad ||
          q.t >= p.b + pad
        )
          continue;
        const candidates = box.flatMap(([x, y], i) =>
          x > q.l && x < q.r && y > q.t && y < q.b ? [i] : [],
        );
        if (!candidates.length) {
          // A shorter neighbor can enter midway along any edge.
          const [l, t] = box[0],
            [r, b] = box[2];
          const side =
            q.t < t ? 0 : q.r > r ? 1 : q.b > b ? 2 : q.l < l ? 3 : -1;
          if (side < 0) continue;
          const steps = traceGap(p, q, w, pad, box, side, false);
          if (steps.length) sides.push({ start: side, steps });
          continue;
        }
        // A taller neighbor may cover both corners in bounds but only
        // intrude near the bottom. Try the other corner if ink blocks a cut.
        for (const i of candidates) {
          const cut = traceGap(p, q, w, pad, box, i, true);
          if (!cut.length) continue;
          if (i % 2) cut.reverse();
          const next = corners.slice();
          next[i] = cut;
          if (valid(normal(next.flat()))) {
            corners[i] = cut;
            break;
          }
        }
      }
      // Insert side steps after trimming corners, in outline traversal order.
      const offset = ({ start, steps }) => {
        const axis = start % 2;
        return Math.abs(steps[0][axis] - box[start][axis]);
      };
      sides.sort((a, b) => a.start - b.start || offset(a) - offset(b));
      for (const { start, steps } of sides) {
        const next = corners.slice();
        next[start] = [...corners[start], ...steps];
        if (valid(normal(next.flat()))) corners[start] = next[start];
      }
      return [normal(corners.flat())];
    }),
  );
}

// A narrow, curved gap can disappear when growing ink. Only accept the
// finer pass when two illustrations stay put and the other row resolves
// into two substantial, aligned scenes spanning the original artwork.
function retryNarrowGutter(scenes, image) {
  const { width: w, height: h } = image;
  const [wide, a, b] = [...scenes].sort((a, b) => b.r - b.l - (a.r - a.l));
  const above = wide.t < a.t;
  if (
    wide.r - wide.l < 0.65 * w ||
    Math.abs(a.t - b.t) > 0.1 * h ||
    Math.abs(a.b - b.b) > 0.1 * h ||
    Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0.06 * w ||
    (above
      ? wide.b > Math.min(a.t, b.t) + 0.05 * h
      : wide.t < Math.max(a.b, b.b) - 0.05 * h)
  )
    return;
  const fine = detect(image, "more");
  if (fine.length !== 4 || !fine.every(valid)) return;
  const boxes = fine.map(bounds);
  const matches = (p, box) =>
    [p.l / w, p.t / h, p.r / w, p.b / h].every(
      (v, i) => Math.abs(v - box[i]) < 0.05,
    );
  const fixed = boxes.slice(above ? 2 : 0, above ? 4 : 2);
  if (![a, b].sort((x, y) => x.l - y.l).every((p, i) => matches(p, fixed[i])))
    return;
  const [left, right] = above ? boxes.slice(0, 2) : boxes.slice(2);
  if (
    Math.abs(left[2] - fixed[0][2]) > 0.1 ||
    Math.abs(right[0] - fixed[1][0]) > 0.1 ||
    !matches(wide, [left[0], left[1], right[2], left[3]]) ||
    !matches(wide, [left[0], right[1], right[2], right[3]])
  )
    return;
  return fine;
}

// Look for whole frames before treating long lines inside them as dividers.
// Trace dark ink using eight-way connectivity. A true gutter
// leaves separate components even when the frame sides bow into the gap.
function isolatedFrames(gray, w, h, paper) {
  const s = Math.min(w, h),
    threshold = paper - 85;
  const seen = new Uint8Array(gray.length),
    queue = new Int32Array(gray.length);
  const frames = [];
  let dark = 0;
  for (let i = 0; i < gray.length; i++) {
    if (seen[i] || gray[i] >= threshold) continue;
    let head = 0,
      tail = 1,
      l = w,
      r = 0,
      t = h,
      b = 0;
    seen[i] = 1;
    queue[0] = i;
    while (head < tail) {
      const k = queue[head++],
        x = k % w,
        y = Math.floor(k / w);
      l = Math.min(l, x);
      r = Math.max(r, x + 1);
      t = Math.min(t, y);
      b = Math.max(b, y + 1);
      for (let row = Math.max(0, y - 1); row <= Math.min(h - 1, y + 1); row++) {
        for (
          let j = row * w + Math.max(0, x - 1);
          j <= row * w + Math.min(w - 1, x + 1);
          j++
        ) {
          if (!seen[j] && gray[j] < threshold) {
            seen[j] = 1;
            queue[tail++] = j;
          }
        }
      }
    }
    dark += tail;
    const width = r - l,
      height = b - t;
    if (
      width < s * 0.14 ||
      height < s * 0.14 ||
      tail > width * height * 0.9 ||
      tail < (width + height) * 1.5
    )
      continue;
    if (hasBorder([queue.subarray(0, tail)], l, t, width, height, w))
      frames.push({ l, t, r, b, pixels: queue.slice(0, tail) });
  }
  if (frames.length < 2 || frames.length > 100) return;
  // A frame contains speech balloons, lettering and sometimes smaller boxes.
  const outer = frames.filter(
    (p) =>
      !frames.some(
        (q) => q !== p && q.l <= p.l && q.t <= p.t && q.r >= p.r && q.b >= p.b,
      ),
  );
  if (outer.length < 2) return;
  // Separate ink components can still have overlapping bounding boxes
  // when a hand-drawn gutter tilts. Count shared rows only once.
  const covered = new Uint8Array(gray.length);
  let count = 0, tilted = false;
  for (const p of outer) {
    for (const q of outer) {
      if (p === q) continue;
      const dx = Math.min(p.r, q.r) - Math.max(p.l, q.l);
      const dy = Math.min(p.b, q.b) - Math.max(p.t, q.t);
      if (Math.min(dx, dy) > s * 0.035) return;
      if (dx > 0 && dy > 0) tilted = true;
    }
    for (let y = p.t; y < p.b; y++)
      for (let i = y * w + p.l; i < y * w + p.r; i++)
        if (!covered[i] && gray[i] < threshold) {
          covered[i] = 1;
          count++;
        }
  }
  // Leave mixed framed and unframed pages to the general detector.
  const complete = count >= dark * 0.96;
  if (tilted && !complete) return;
  // Touching frames can form a single component. Defer to line detection
  // when a thin ridge crosses almost the entire interior between two edges.
  function divider(start, end, from, to, step, stride) {
    const offset = Math.max(2, Math.round(s * 0.006));
    const inset = Math.max(offset, Math.floor((end - start) * 0.1));
    for (let a = start + inset; a < end - inset; a++) {
      let hits = 0;
      for (let i = from; i < to; i++) {
        const j = a * step + i * stride;
        const limit = Math.min(
          threshold,
          gray[j - offset * step] - 18,
          gray[j + offset * step] - 18,
        );
        for (let k = -2; k <= 2; k++)
          if (gray[j + k * step] < limit) {
            hits++;
            break;
          }
        if (i - from - hits > (to - from) * 0.1) break;
      }
      if (hits > (to - from) * 0.9) return a;
    }
  }
  const framesOut = [];
  for (const frame of outer) {
    const { l, t, r, b } = frame;
    if (divider(l, r, t, b, 1, w)) return;
    const line = divider(t, b, l, r, w, 1);
    if (!line) {
      framesOut.push(frame);
      continue;
    }
    // A speck joining two stacked frames can make an internal scene line
    // look like a stronger divider. Trust a bright gutter only when both
    // halves match the size and alignment of other frames in the strip.
    const similar = outer.filter(
      (f) =>
        Math.abs(f.l - l) + Math.abs(f.r - r) < s * 0.06 &&
        Math.abs(f.b - f.t - (b - t) / 2) < (b - t) * 0.07,
    );
    if (similar.length < 2 || Math.abs(line - (t + b) / 2) > (b - t) * 0.08)
      return;
    let split,
      best = (r - l) * 0.4;
    const radius = Math.round(s * 0.015);
    for (let y = line - radius; y <= line + radius; y++) {
      let white = 0;
      for (let x = l; x < r; x++) if (gray[y * w + x] >= paper - 18) white++;
      if (white > best) {
        split = y;
        best = white;
      }
    }
    if (!split) return;
    framesOut.push({ ...frame, b: split }, { ...frame, t: split });
  }
  if (tilted) {
    if (framesOut.length !== outer.length) return;
    for (const frame of framesOut) {
      // Only the two extreme pixels per row can contribute to the hull.
      const left = new Int32Array(frame.b - frame.t).fill(w);
      const right = new Int32Array(left.length);
      for (const i of frame.pixels) {
        const row = Math.floor(i / w) - frame.t;
        left[row] = Math.min(left[row], i % w);
        right[row] = Math.max(right[row], i % w);
      }
      const edges = [];
      for (let i = 0; i < left.length; i++) {
        const y = frame.t + i;
        edges.push([left[i] - 1, y - 1], [left[i] - 1, y + 2],
          [right[i] + 2, y - 1], [right[i] + 2, y + 2]);
      }
      frame.outline = mergeOutline(edges, []);
      if (!valid(frame.outline.map(([x, y]) => [clamp(x / w), clamp(y / h)]))) return;
    }
  }
  return { frames: framesOut, complete };
}

function hasBorder(parts, l, t, width, height, w) {
  // Measure how much of each side is actually drawn, allowing for skew.
  const top = new Uint8Array(width),
    bottom = new Uint8Array(width),
    left = new Uint8Array(height),
    right = new Uint8Array(height);
  for (const part of parts)
    for (const k of part) {
      const x = (k % w) - l,
        y = Math.floor(k / w) - t;
      if (y < height * 0.055) top[x] = 1;
      if (y >= height * 0.945) bottom[x] = 1;
      if (x < width * 0.055) left[y] = 1;
      if (x >= width * 0.945) right[y] = 1;
    }
  const coverage = [top, bottom, left, right].map(
    (side) => side.reduce((a, b) => a + b, 0) / side.length,
  );
  // Allow one bowed edge when the other three are nearly continuous.
  return (
    coverage.every((v) => v > 0.83) ||
    (Math.min(...coverage) > 0.6 &&
      coverage.filter((v) => v > 0.92).length === 3)
  );
}

// On pages without a repeated caption layout, look for small islands of
// ink near a much heavier drawing. Never merge across a rectangular border.
function joinAnnotations(large, small, w, h, mask, queue) {
  const s = Math.min(w, h);
  for (const p of [...large].sort((a, b) => a.count - b.count)) {
    const width = p.r - p.l,
      height = p.b - p.t;
    const anchors = large.filter((d) => p.count < d.count * 0.17);
    if (!anchors.length || hasBorder(p.parts, p.l, p.t, width, height, w))
      continue;
    const text = lettering(p, w, mask, queue);
    let parent,
      best = Infinity;
    for (const d of anchors) {
      const overlap = (Math.min(d.r, p.r) - Math.max(d.l, p.l)) / width;
      const dh = d.b - d.t;
      if (overlap < 0.6 || height > 0.7 * dh) continue;
      const inside = p.l >= d.l && p.r <= d.r && p.t >= d.t && p.b <= d.b;
      const caption =
        ((text && width > 1.5 * height) ||
          (p.b >= h - 1 &&
            width > height &&
            p.count < 0.04 * d.count &&
            small.some(
              (q) =>
                q.l >= p.r &&
                q.l - p.r < s * 0.03 &&
                Math.abs(q.t - p.t) < s * 0.03 &&
                q.count > 0.2 * p.count,
            ))) &&
        p.t >= d.b &&
        p.t - d.b < s * 0.07;
      // Balloons are sparse and typically end just above or alongside
      // their speaker. A caption on the previous row can be just as close.
      const bubble =
        !text &&
        width > height &&
        p.count < width * height * 0.25 &&
        p.t < d.t &&
        p.b >= d.t - s * 0.05 &&
        p.b < d.t + dh * 0.35;
      // A detached balloon next to a head can protrude slightly past
      // the drawing while sitting entirely within its vertical span.
      const beside = dh > h * 0.55 && !text && width > height &&
        overlap > 0.75 && p.t >= d.t && p.b <= d.b &&
        height < dh * 0.2 && p.count < d.count * 0.05;
      if (!inside && !caption && !bubble && !beside) continue;
      const score = Math.max(0, d.t - p.b, p.t - d.b) + width * (1 - overlap);
      if (score < best) {
        best = score;
        parent = d;
      }
    }
    if (parent) {
      attach(parent, p);
      large.splice(large.indexOf(p), 1);
    }
  }
  // Sweep from the illustration outward so subsequent lines can attach
  // even when the last line is nearer another drawing.
  for (const d of large) {
    const gap = s * 0.06;
    const anchor = d.b;
    const words = small
      .filter(
        (p) =>
          p.t >= anchor &&
          p.t - anchor < s * 0.23 &&
          p.b - p.t < s * 0.1 &&
          p.count > w * h * 0.00015 &&
          p.l >= d.l &&
          p.r <= d.r,
      )
      .sort((a, b) => a.t - b.t);
    for (const word of words) {
      if (
        word.t - d.b > gap ||
        large.some(
          (q) =>
            q !== d &&
            q.t < word.b &&
            q.b > word.t &&
            q.l < word.r &&
            q.r > word.l,
        )
      )
        continue;
      attach(d, word);
      small.splice(small.indexOf(word), 1);
    }
  }
  if (large.length === 1) {
    const d = large[0];
    const heading = small.filter(
      (p) =>
        p.b < d.t &&
        d.t - p.b < s * 0.24 &&
        p.b - p.t < s * 0.08 &&
        p.count > w * h * 0.00015,
    );
    if (heading.length >= 3 && heading.some((p) => d.t - p.b < s * 0.14)) {
      for (const p of heading) {
        attach(d, p);
        small.splice(small.indexOf(p), 1);
      }
    }
  }
}

// Look for repeated illustration + caption units before attaching individual
// words by distance. The last line can be nearer to the next drawing.
function captionLayout(drawings, large, small, w, h) {
  const s = Math.min(w, h);
  const pieces = [
    ...large,
    ...small.filter((p) => p.count > Math.max(3, w * h * 0.000032)),
  ];
  const rows = [];
  for (const p of drawings.sort((a, b) => a.t - b.t)) {
    const row = rows.at(-1);
    if (row && row.b - p.t > 0.5 * Math.min(row.b - row.t, p.b - p.t)) {
      row.items.push(p);
      row.b = Math.max(row.b, p.b);
    } else rows.push({ t: p.t, b: p.b, items: [p] });
  }
  const groups = [];
  for (let j = 0; j < rows.length; j++) {
    const row = rows[j],
      top = j ? row.t : 0,
      bottom = rows[j + 1]?.t ?? h;
    const members = pieces.filter((p) => p.t >= top && p.t < bottom);
    if (members.some((p) => p.b > bottom)) return;
    // A column break must run through both picture and caption. A prop
    // overlapping the figure horizontally stays in its column.
    const anchors = row.items.sort((a, b) => a.l - b.l);
    let left = 0;
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i],
        next = anchors[i + 1];
      let right = w;
      if (next) {
        let best = s * 0.012,
          start = a.r;
        for (const p of members
          .filter((p) => p.r > a.r && p.l < next.l)
          .sort((a, b) => a.l - b.l)
          .concat(next)) {
          if (p.l - start > best) {
            best = p.l - start;
            right = (p.l + start) / 2;
          }
          start = Math.max(start, p.r);
        }
        if (right === w) return;
      }
      const group = members.filter((p) => p.l >= left && p.l < right);
      left = right;
      const height = a.b - a.t;
      const caption = group.filter((p) => p.t >= a.b);
      if (!caption.length || caption.some((p) => p.b - p.t > height * 0.4))
        return;
      const range = (items) => ({
        l: Math.min(...items.map((p) => p.l)),
        r: Math.max(...items.map((p) => p.r)),
        t: Math.min(...items.map((p) => p.t)),
        b: Math.max(...items.map((p) => p.b)),
      });
      const text = range(caption);
      if (
        text.t - a.b > height * 0.3 ||
        text.r - text.l < (a.r - a.l) * 0.6 ||
        text.l > a.r ||
        text.r < a.l
      )
        return;
      // Require repeated evidence of separate words or lines, rather than a
      // single small illustration underneath another one.
      if (caption.length < 2 || text.b - text.t > height * 0.8) return;
      groups.push(range(group));
    }
  }
  return groups;
}

// Require actual surrounding ink, not just overlapping panel bounds.
function surrounds(outer, p, w) {
  let left = false,
    right = false,
    above = false,
    below = false;
  for (const part of outer.parts)
    for (const k of part) {
      const x = k % w,
        y = Math.floor(k / w);
      if (y >= p.t && y < p.b) {
        if (x < p.l) left = true;
        if (x >= p.r) right = true;
      }
      if (x >= p.l && x < p.r) {
        if (y < p.t) above = true;
        if (y >= p.b) below = true;
      }
      if (left && right && above && below) return true;
    }
  return false;
}

// Reuse the emptied component mask and queue to inspect undilated strokes.
// A continuous enclosing border is evidence for an inset, even if it has text.
function lettering(p, w, mask, queue) {
  for (const part of p.parts) for (const k of part) mask[k] = 1;
  let strokes = 0,
    framed = false;
  const neighbors = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
  for (const part of p.parts)
    for (const start of part) {
      if (!mask[start]) continue;
      let tail = 1,
        l = p.r,
        r = p.l,
        t = p.b,
        b = p.t;
      queue[0] = start;
      mask[start] = 0;
      for (let i = 0; i < tail; i++) {
        const k = queue[i],
          x = k % w,
          y = Math.floor(k / w);
        l = Math.min(l, x);
        r = Math.max(r, x + 1);
        t = Math.min(t, y);
        b = Math.max(b, y + 1);
        for (const delta of neighbors)
          if (mask[k + delta]) {
            mask[k + delta] = 0;
            queue[tail++] = k + delta;
          }
      }
      if (r - l >= (p.r - p.l) * 0.8 && b - t >= (p.b - p.t) * 0.8)
        framed = true;
      if (tail >= Math.max(4, p.count * 0.005)) strokes++;
    }
  return !framed && strokes >= 5;
}

function nearest(p, drawings, limit, w) {
  let index;
  for (const [i, d] of drawings.entries()) {
    const dist = Math.hypot(
      Math.max(0, p.l - d.r, d.l - p.r),
      Math.max(0, p.t - d.b, d.t - p.b),
    );
    // A word in a balloon may also touch the bounding box of an offset
    // scene. Prefer the drawing whose ink encloses it, regardless of order.
    if (dist === 0 && limit === 0 && w) {
      const encloses = (q) =>
        q.l < p.l && q.r > p.r && q.t < p.t && q.b > p.b && surrounds(q, p, w);
      if (encloses(d) && !encloses(drawings[index])) index = i;
    }
    if (dist < limit) {
      limit = dist;
      index = i;
    }
  }
  return index;
}

function attach(group, p) {
  group.parts.push(...p.parts);
  group.l = Math.min(group.l, p.l);
  group.t = Math.min(group.t, p.t);
  group.r = Math.max(group.r, p.r);
  group.b = Math.max(group.b, p.b);
}

// Captions can already be joined to some drawings, or extend past the
// start of the next row. Match by column before measuring vertical distance.
function staggeredCaptions(drawings, large, small, w, h) {
  const groups = drawings.map((p) => ({ ...p, parts: [...p.parts] }));
  const below = new Set();
  const loose = [];
  for (const p of [...large, ...small]) {
    if (drawings.includes(p) || p.count <= w * h * 0.000032) continue;
    const width = p.r - p.l,
      height = p.b - p.t;
    let best = Infinity,
      index;
    for (const [i, d] of drawings.entries()) {
      const overlap = Math.min(p.r, d.r) - Math.max(p.l, d.l);
      const gap = p.t - d.b;
      const inside = p.t >= d.t && p.b <= d.b && overlap >= 0.9 * width;
      const caption =
        gap >= 0 &&
        gap < 0.28 * (d.b - d.t) &&
        height < 0.5 * (d.b - d.t) &&
        overlap > 0.6 * width;
      // A detached bubble or light wash may straddle the top of a scene.
      // Require substantial overlap so the previous row's last line stays there.
      const overhang =
        p.t < d.t &&
        p.b - d.t >= height * 0.5 &&
        height < (d.b - d.t) * 0.5 &&
        overlap >= width * 0.9 &&
        p.count < d.count * 0.15;
      if (!inside && !caption && !overhang) continue;
      const score = (inside ? 0 : overhang ? d.t - p.t : gap) + width - overlap;
      if (score < best) {
        best = score;
        index = i;
      }
    }
    if (index == null) {
      if (large.includes(p)) return;
      loose.push(p);
      continue;
    } else if (
      p.t >= drawings[index].b &&
      width > 0.3 * (drawings[index].r - drawings[index].l)
    )
      below.add(index);
    attach(groups[index], p);
  }
  // Require recurring captions before subsuming any large components.
  if (below.size < 2) return;
  // Measure loose words against the scene including its bubbles. Freeze
  // the bounds so a chain of small marks cannot bridge two panels.
  const anchors = groups.map(({ l, t, r, b }) => ({ l, t, r, b }));
  for (const p of loose) {
    const index = nearest(p, anchors, 0.095 * Math.min(w, h));
    if (index != null) attach(groups[index], p);
  }
  return groups;
}

// In local coordinates, depth runs inward from the edge and row runs
// along it. Each row has an interval of safe cuts between the last pixel
// of the neighbor and the first pixel of this scene.
function traceGap(p, q, w, pad, box, start, corner) {
  const [x, y] = box[start];
  const sx = start === 0 || start === 3 ? 1 : -1;
  const sy = start < 2 ? 1 : -1;
  const horizontal = start % 2 === 0;
  const width = p.r - p.l + 2 * pad,
    height = p.b - p.t + 2 * pad;
  for (const transpose of corner ? [false, true] : [horizontal]) {
    const length = transpose ? width : height;
    const span = transpose ? height : width;
    const foreign = new Int32Array(length);
    const own = new Int32Array(length).fill(span);
    function scan(scene, neighbor) {
      for (const part of scene.parts)
        for (const k of part) {
          const dx = sx * ((k % w) - x) - (sx < 0 ? 1 : 0);
          const dy = sy * (Math.floor(k / w) - y) - (sy < 0 ? 1 : 0);
          if (dx < 0 || dy < 0 || dx >= width || dy >= height) continue;
          const row = transpose ? dx : dy,
            depth = transpose ? dy : dx;
          if (neighbor) foreign[row] = Math.max(foreign[row], depth + 1);
          else own[row] = Math.min(own[row], depth);
        }
    }
    scan(q, true);
    const last = foreign.findLastIndex((d) => d > 0);
    if (last < 0) return [];
    scan(p, false);
    // Prefer a paper buffer on every turn, even when a tighter single
    // rectangle would fit. Only relax it for genuinely narrow gutters.
    for (let gap = pad; gap >= 0; gap--) {
      const bands = [];
      let band,
        blocked = false;
      for (let row = 0; row < Math.min(length, last + gap + 1); row++) {
        let depth = 0;
        for (
          let j = Math.max(0, row - gap);
          j <= Math.min(length - 1, row + gap);
          j++
        )
          depth = Math.max(depth, foreign[j]);
        if (!depth && !corner) {
          band = null;
          continue;
        }
        const low = depth ? depth + gap : 0,
          high = own[row];
        if (low >= span || low > high) {
          blocked = true;
          break;
        }
        // Keep extending this segment while one cut works for every row.
        if (!band || low > band.high || high < band.low) {
          band = { start: row, end: row + 1, low, high };
          bands.push(band);
        } else {
          band.end = row + 1;
          band.low = Math.max(band.low, low);
          band.high = Math.min(band.high, high);
        }
      }
      if (blocked) continue;
      const path = [];
      const point = (d, r) =>
        transpose ? [x + sx * r, y + sy * d] : [x + sx * d, y + sy * r];
      for (let i = 0; i < bands.length; i++) {
        const { start, end, low } = bands[i];
        if (!low) {
          blocked = true;
          break;
        }
        if (i ? bands[i - 1].end < start : !corner) path.push(point(0, start));
        path.push(point(low, start), point(low, end));
        if (!bands[i + 1] || bands[i + 1].start > end) path.push(point(0, end));
      }
      if (blocked) continue;
      // A one-pixel jog can be smaller than the editor's minimum edge.
      // Retry with less padding instead of discarding the entire cut.
      if (
        path.some(
          ([a, b], i) =>
            i &&
            Math.abs(a - path[i - 1][0]) + Math.abs(b - path[i - 1][1]) < 2,
        )
      )
        continue;
      if (corner && !transpose) path.reverse();
      return path;
    }
  }
  return [];
}
