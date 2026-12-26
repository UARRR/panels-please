const $ = (id) => document.getElementById(id);
export function createCarousel({
  select,
  draw,
  key,
  warmThumbnails,
  getArtwork,
  transformArtwork,
  finishArtwork,
}) {
  const dots = $("dots");
  let slide = $("output"),
    neighbor = $("neighbor");
  const spare = neighbor.cloneNode();
  spare.removeAttribute("id");
  neighbor.after(spare);
  const pool = [slide, neighbor, spare];
  const rendered = new Map();
  let idle;
  function paint(canvas = slide, i = index) {
    const signature = key(i);
    if (rendered.get(canvas) === signature) return;
    draw(canvas, i);
    rendered.set(canvas, signature);
  }
  // Prepare the next view a slide at a time. Never repaint a visible canvas.
  function warm() {
    if (!count || swipe || pinch || trackpad) return;
    const center = active ? index : 0;
    const targets = [center, center + 1, center ? center - 1 : 2].filter(
      (i) => i >= 0 && i < count,
    );
    const keys = targets.map(key);
    const missing = keys.findIndex(
      (k) => !pool.some((c) => rendered.get(c) === k),
    );
    if (missing < 0) {
      if (!active) warmThumbnails();
      return;
    }
    const canvas = pool.find(
      (c) => (!active || c.hidden) && !keys.includes(rendered.get(c)),
    );
    if (!canvas) return;
    paint(canvas, targets[missing]);
    scheduleWarm(40);
  }
  function scheduleWarm(delay) {
    clearTimeout(idle);
    idle = setTimeout(warm, delay);
  }
  function reset() {
    clear();
    clearTimeout(idle);
    clearTimeout(wheelTimer);
    active = false;
    count = 0;
    rendered.clear();
    for (const canvas of pool) canvas.width = canvas.height = 1;
  }
  function promote() {
    [slide, neighbor] = [neighbor, slide];
    slide.id = "output";
    slide.hidden = false;
    slide.removeAttribute("aria-hidden");
    neighbor.id = "neighbor";
    neighbor.hidden = true;
    neighbor.setAttribute("aria-hidden", "true");
  }
  function prepareNeighbor(next) {
    const signature = key(next);
    const cached = pool.find(
      (c) => c !== slide && rendered.get(c) === signature,
    );
    if (cached && cached !== neighbor) {
      neighbor.hidden = true;
      neighbor.removeAttribute("id");
      neighbor = cached;
      neighbor.id = "neighbor";
    }
    paint(neighbor, next);
  }
  let index = 0,
    count = 0,
    swipe,
    active = false,
    adjacent,
    pinch,
    wheelTimer,
    settleTimer,
    trackpad = null;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function clear() {
    clearTimeout(settleTimer);
    trackpad = null;
    swipe = null;
    adjacent = null;
    for (const el of [slide, neighbor]) {
      el.getAnimations().forEach((a) => a.cancel());
      el.style.transform = "";
    }
    neighbor.hidden = true;
  }
  function update(enabled, i, total) {
    clear();
    const switching = enabled !== active;
    if (switching) {
      wheel = wheelGesture();
      lastHorizontal = -Infinity;
    }
    active = enabled;
    pinch = null;
    clearTimeout(wheelTimer);
    index = i;
    count = total;
    if (active && count && rendered.get(slide) !== key(i)) {
      prepareNeighbor(i);
      promote();
    }
    scheduleWarm(switching ? 430 : active ? 210 : 120);
    $("canvasTools").hidden = active;
    $("view").classList.toggle("instagram", active);
    // Swipes and arrow clicks update the carousel without a full editor refresh.
    const prev = $("prevSlide");
    const next = $("nextSlide");
    prev.hidden = prev.disabled = !active || index <= 0;
    next.hidden = next.disabled = !active || index >= count - 1;
    dots.hidden = $("badge").hidden = !active || count < 2;
    $("position").textContent = active
      ? "Slide " + (index + 1) + " of " + count
      : "";
    $("badge").textContent = index + 1 + "/" + count;
    if (!active) return;
    const start = Math.max(0, Math.min(index - 3, count - 7));
    while (dots.childElementCount > Math.min(count, 7))
      dots.lastElementChild.remove();
    for (let j = start; j < Math.min(count, start + 7); j++) {
      const dot =
        dots.children[j - start] ||
        dots.appendChild(document.createElement("button"));
      dot.setAttribute("aria-label", "Slide " + (j + 1));
      if (j === index) dot.setAttribute("aria-current", "true");
      else dot.removeAttribute("aria-current");
      dot.className = "";
      if ((j === start && start > 0) || (j === start + 6 && j < count - 1))
        dot.className = "small";
      dot.onclick = () => go(j);
    }
  }
  function show(offset, direction, width = slide.clientWidth) {
    const next = index + direction;
    if (adjacent !== next) {
      adjacent = next;
      const valid = next >= 0 && next < count;
      if (valid) prepareNeighbor(next);
      neighbor.hidden = !valid;
    }
    slide.style.transform = `translate3d(${offset}px,0,0)`;
    neighbor.style.transform = `translate3d(${offset + direction * width}px,0,0)`;
  }
  // Return both canvases together after a short drag or an end-of-list pull.
  function settle() {
    const from = [slide, neighbor].map((el) => el.style.transform);
    const visible = !neighbor.hidden;
    const direction = adjacent - index;
    clear();
    if (!from[0] || reduced.matches) return;
    const timing = { duration: 185, easing: "cubic-bezier(.22,.7,.25,1)" };
    slide.animate(
      [{ transform: from[0] }, { transform: "translateX(0)" }],
      timing,
    );
    if (visible) {
      neighbor.hidden = false;
      neighbor.animate(
        [
          { transform: from[1] },
          { transform: `translateX(${direction * slide.clientWidth}px)` },
        ],
        timing,
      ).onfinish = () => {
        neighbor.hidden = true;
      };
    }
  }
  function go(next, offset = 0) {
    if (next < 0 || next >= count || index === next) return;
    finishPinch();
    const dir = Math.sign(next - index);
    const width = slide.clientWidth;
    // Promote the exact canvas already following the gesture.
    clear();
    prepareNeighbor(next);
    promote();
    select(next);
    if (reduced.matches || Math.abs(offset) >= width) return;
    neighbor.hidden = false;
    const timing = {
      duration: 145 + 55 * (1 - Math.abs(offset) / width),
      easing: "cubic-bezier(.2,.72,.24,1)",
    };
    const frame = (x) => ({ transform: `translate3d(${x}px,0,0)` });
    slide.animate([frame(offset + dir * width), frame(0)], timing);
    neighbor.animate([frame(offset), frame(-dir * width)], timing).onfinish =
      () => {
        neighbor.hidden = true;
      };
  }
  $("prevSlide").onclick = () => go(index - 1);
  $("nextSlide").onclick = () => go(index + 1);
  const slides = $("slides");
  const fingers = new Map();
  function pair() {
    const [a, b] = fingers.values();
    return {
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
      d: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
    };
  }
  function finishPinch() {
    clearTimeout(wheelTimer);
    const changed = pinch?.changed;
    pinch = null;
    if (changed) finishArtwork();
  }
  function beginPinch(kind) {
    finishPinch();
    const artwork = getArtwork();
    if (!artwork) return;
    clear();
    pinch = { ...artwork, kind, factor: 1 };
  }
  slides.onpointerdown = (e) => {
    if (!active || e.button !== 0) return;
    // Mouse and pen drags bubble to the normal artwork drag handler.
    if (e.pointerType !== "touch") {
      finishPinch();
      clear();
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    slides.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, e);
    if (fingers.size === 2) {
      beginPinch("touch");
      if (pinch) pinch.origin = pair();
    } else if (fingers.size === 1) {
      finishPinch();
      clear();
      swipe = {
        x: e.clientX,
        y: e.clientY,
        id: e.pointerId,
        time: performance.now(),
        offset: 0,
      };
    }
  };
  slides.onpointermove = (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, e);
    if (pinch?.kind === "touch" && fingers.size === 2) {
      const f = pair(),
        a = pinch.origin;
      transformArtwork(
        pinch,
        f.d / a.d,
        (f.x - a.x) / slide.clientWidth,
        (f.y - a.y) / slide.clientHeight,
      );
      return;
    }
    if (!swipe || swipe.id !== e.pointerId) return;
    const x = e.clientX - swipe.x;
    if (!swipe.axis) {
      const y = Math.abs(e.clientY - swipe.y);
      if (Math.max(Math.abs(x), y) < 6) return;
      swipe.axis = Math.abs(x) > y ? "x" : "y";
    }
    if (swipe.axis !== "x") return;
    const dir = x < 0 ? 1 : -1;
    swipe.offset = Math.sign(x) * Math.min(slide.clientWidth, Math.abs(x));
    if (index + dir < 0 || index + dir >= count) swipe.offset *= 0.16;
    show(swipe.offset, dir);
  };
  function releaseFinger(e) {
    if (
      fingers.delete(e.pointerId) &&
      pinch?.kind === "touch" &&
      fingers.size < 2
    )
      finishPinch();
  }
  slides.onpointercancel = (e) => {
    releaseFinger(e);
    clear();
  };
  slides.onpointerup = (e) => {
    releaseFinger(e);
    if (!swipe || swipe.id !== e.pointerId) return;
    const { offset, time } = swipe;
    swipe = null;
    releaseSlide(offset, performance.now() - time);
  };
  function releaseSlide(offset, elapsed) {
    const target = index - Math.sign(offset);
    if (
      target >= 0 &&
      target < count &&
      shouldAdvance(offset, slide.clientWidth, elapsed)
    )
      go(target, offset);
    else settle();
  }

  // Wheel events have no portable touchend. Follow every horizontal delta
  // until a short idle gap, then use the same release as a finger swipe.
  function followTrackpad(delta, time) {
    const width = trackpad?.width ?? slide.clientWidth;
    const signal = wheel(delta, time);
    // A distinct second impulse can arrive before the idle timer expires.
    if (
      trackpad &&
      signal &&
      signal === trackpad.intent &&
      signal === Math.sign(trackpad.distance) &&
      time - trackpad.start >= 110
    ) {
      finishTrackpad();
    }
    if (!trackpad) {
      // A settled gesture can still send inertial deltas.
      if (signal === 0 && wheel.latched()) return;
      clear();
      trackpad = { start: time, distance: 0, width, peak: 0, tail: 0 };
    }
    const drag = trackpad;
    if (signal && !drag.intent) drag.intent = signal;
    drag.last = time;
    drag.peak = Math.max(drag.peak, Math.abs(delta));
    drag.tail = drag.peak >= 18 && Math.abs(delta) <= 4 ? drag.tail + 1 : 0;
    drag.distance = Math.min(width, Math.max(-width, drag.distance + delta));
    const direction = Math.sign(drag.distance);
    const boundary = index + direction < 0 || index + direction >= count;
    const offset = -drag.distance * (boundary ? 0.16 : 1);
    drag.offset = offset;
    if (!reduced.matches) {
      if (direction) show(offset, direction, width);
      else {
        slide.style.transform = "";
        neighbor.hidden = true;
        adjacent = null;
      }
    }
    clearTimeout(settleTimer);
    // Ignore the long stream of tiny deceleration events once we have settled.
    if (
      Math.abs(offset) >= width ||
      (drag.tail >= 3 && Math.abs(offset) > width * 0.19)
    )
      finishTrackpad();
    else settleTimer = setTimeout(finishTrackpad, 54);
  }
  function finishTrackpad() {
    const drag = trackpad;
    trackpad = null;
    releaseSlide(drag.offset, drag.last - drag.start);
  }
  // Safari uses GestureEvents. Chromium and Firefox send Ctrl-wheel pinches.
  const view = $("view");
  view.addEventListener("gesturestart", (e) => {
    if (!active) return;
    e.preventDefault();
    if (!fingers.size) beginPinch("gesture");
  });
  view.addEventListener("gesturechange", (e) => {
    if (!active) return;
    e.preventDefault();
    if (pinch?.kind === "gesture" && Number.isFinite(e.scale))
      transformArtwork(pinch, e.scale);
  });
  view.addEventListener("gestureend", () => {
    if (pinch?.kind === "gesture") finishPinch();
  });
  let wheel = wheelGesture(),
    lastHorizontal = -Infinity;
  $("view").addEventListener(
    "wheel",
    (e) => {
      if (!active || swipe || e.buttons || fingers.size) return;
      const unit =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? slide.clientWidth : 1;
      const x = e.deltaX || (e.shiftKey ? e.deltaY : 0);
      const horizontal =
        !e.ctrlKey && x && (e.shiftKey || Math.abs(x) > Math.abs(e.deltaY));
      if (!horizontal && !e.deltaY) return;
      e.preventDefault();
      if (pinch?.kind === "gesture") return;
      if (!horizontal) {
        // Ignore small vertical tails from diagonal two-finger swipes.
        if (
          !e.ctrlKey &&
          (e.timeStamp - lastHorizontal < 160 ||
            Math.abs(e.deltaX) * 2 > Math.abs(e.deltaY))
        )
          return;
        if (!pinch) beginPinch("wheel");
        if (!pinch) return;
        const amount = e.ctrlKey
          ? e.deltaY * 0.01
          : Math.sign(e.deltaY) *
            Math.min(0.25, Math.abs(e.deltaY) * unit * 0.0015);
        pinch.factor = Math.max(
          25 / pinch.scale,
          Math.min(400 / pinch.scale, pinch.factor * Math.exp(-amount)),
        );
        transformArtwork(pinch, pinch.factor);
        clearTimeout(wheelTimer);
        wheelTimer = setTimeout(finishPinch, 180);
        return;
      }
      lastHorizontal = e.timeStamp;
      if (pinch) finishPinch();
      followTrackpad(x * unit, e.timeStamp);
    },
    { passive: false },
  );
  return { update, go, paint, reset };
}

// A trackpad can send hundreds of events per swipe, including pauses and
// acceleration spikes. Keep the gesture latched until idle or a new push
// after a quiet tail. A deliberate reversal can interrupt immediately.
export function wheelGesture() {
  let last = -Infinity,
    firedAt = -Infinity,
    direction = 0,
    distance = 0,
    quiet = 0,
    rising = 0,
    reverse = 0;
  function sample(delta, time) {
    const speed = Math.abs(delta),
      sign = Math.sign(delta);
    if (!speed) return 0;
    const gap = time - last;
    last = time;
    const locked = Number.isFinite(firedAt);
    // A second flick can build over several frames after the first has faded.
    const rested = quiet >= 3 || (quiet > 0 && gap > 54);
    const freshPush =
      locked &&
      time - firedAt >= 105 &&
      ((rested && speed >= 30) ||
        (rising && speed >= Math.max(20, rising * 1.35)));
    rising = (rested || rising) && speed > Math.max(6, rising) ? speed : 0;
    if (gap > 115 || freshPush || (!locked && gap > 54)) {
      firedAt = -Infinity;
      distance = reverse = quiet = rising = 0;
    }
    if (Number.isFinite(firedAt)) {
      quiet = speed <= 6 ? quiet + 1 : 0;
      if (sign === direction) {
        reverse = 0;
        return 0;
      }
      reverse += speed;
      if (reverse < 24) return 0;
    } else {
      if (sign !== direction) distance = 0;
      direction = sign;
      distance += speed;
      if (distance < 24) return 0;
    }
    direction = sign;
    firedAt = time;
    quiet = reverse = rising = 0;
    return direction;
  }
  sample.latched = () => Number.isFinite(firedAt);
  return sample;
}

export function shouldAdvance(offset, width, elapsed) {
  const distance = Math.abs(offset);
  return distance > width * 0.19 || (distance > 24 && elapsed < 260);
}
export function snapSlide(x, y, width, height, bypass = false) {
  return [x, y].map((n, i) =>
    !bypass && Math.abs(n * (i ? height : width)) <= 5
      ? 0
      : Math.min(1, Math.max(-1, n)),
  );
}
