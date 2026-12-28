import { clamp } from "./geometry.js";

// Track translation in CSS pixels. Resizing the actual page keeps the handles
// and strokes at their normal size while the comic grows underneath them.
export function canvasNavigation(
  view,
  page,
  { resize, actions, busy, cancelEdit, enabled, selection },
) {
  let zoom = 1,
    dx = 0,
    dy = 0,
    width = 0,
    height = 0,
    pan,
    pinch,
    gesture;
  const touches = new Map();
  let baseWidth;
  function position(w = width, h = height, compact = false) {
    // When the drawer changes the fit scale, preserve the point at the
    // center of the viewport. Pinch gestures already supply their own pivot.
    if (compact && baseWidth) {
      const ratio = w / zoom / baseWidth;
      dx *= ratio;
      dy *= ratio;
    }
    baseWidth = w / zoom;
    width = w;
    height = h;
    // Keep a sliver of paper within reach when panning past a page edge.
    const maxX = (view.clientWidth + width) / 2 - 36;
    const maxY = (view.clientHeight + height) / 2 - 36;
    dx = clamp(dx, -maxX, maxX);
    dy = clamp(dy, -maxY, maxY);
    page.style.transform = "translate(" + dx + "px," + dy + "px)";
  }
  let motion;
  function stop() {
    cancelAnimationFrame(motion);
  }
  function fit() {
    stop();
    const start = performance.now(),
      z0 = zoom,
      x0 = dx,
      y0 = dy;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    function tick(now) {
      const progress = reduced ? 1 : clamp((now - start) / 310);
      const f = 1 - (1 - progress) ** 3;
      zoom = z0 + (1 - z0) * f;
      dx = x0 * (1 - f);
      dy = y0 * (1 - f);
      resize();
      if (progress < 1) motion = requestAnimationFrame(tick);
    }
    tick(start);
  }
  function reset() {
    stop();
    zoom = 1;
    dx = dy = 0;
    view.classList.remove("hand", "magnify");
  }
  function anchor(x, y) {
    const box = page.getBoundingClientRect();
    // Some gesture events omit pointer coordinates.
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      const viewport = view.getBoundingClientRect();
      x = viewport.left + viewport.width / 2;
      y = viewport.top + viewport.height / 2;
    }
    return {
      zoom,
      x,
      y,
      rx: x - box.left - box.width / 2,
      ry: y - box.top - box.height / 2,
      dx,
      dy,
    };
  }
  function move(start, scale, x = start.x, y = start.y) {
    const next = clamp(start.zoom * scale, 0.1, 16);
    const growth = next / start.zoom - 1;
    dx = start.dx + x - start.x - start.rx * growth;
    dy = start.dy + y - start.y - start.ry * growth;
    if (next !== zoom) {
      zoom = next;
      resize();
    } else {
      position();
      actions();
    }
  }
  view.addEventListener(
    "wheel",
    (e) => {
      if (!enabled()) return;
      e.preventDefault();
      if (busy() || gesture || touches.size || pan) return;
      const unit =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.clientHeight : 1;
      if (!e.metaKey && !e.ctrlKey) {
        dx -= (e.deltaX || (e.shiftKey ? e.deltaY : 0)) * unit;
        if (!e.shiftKey) dy -= e.deltaY * unit;
        position();
        actions();
        return;
      }
      const amount = e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0025);
      move(anchor(e.clientX, e.clientY), Math.exp(-clamp(amount, -0.6, 0.6)));
    },
    { passive: false },
  );

  // Safari sends trackpad pinches as GestureEvents instead of Ctrl-wheel.
  view.addEventListener("gesturestart", (e) => {
    if (!enabled()) return;
    e.preventDefault();
    if (!busy() && !touches.size && !pan)
      gesture = anchor(e.clientX, e.clientY);
  });
  view.addEventListener("gesturechange", (e) => {
    if (!enabled()) return;
    e.preventDefault();
    if (gesture && Number.isFinite(e.scale)) move(gesture, e.scale);
  });
  view.addEventListener("gestureend", () => {
    gesture = null;
  });

  function fingers() {
    const [a, b] = touches.values();
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  }
  function startPinch() {
    const { x, y, d } = fingers();
    pinch = { start: anchor(x, y), d };
  }
  view.addEventListener(
    "pointerdown",
    (e) => {
      if (!enabled()) return;
      if (e.pointerType === "touch") {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 1) return;
        e.stopPropagation();
        cancelEdit();
        view.setPointerCapture(e.pointerId);
        if (touches.size === 2) startPinch();
        return;
      }
      if (e.button === 0 && view.classList.contains("magnify") && !busy()) {
        e.preventDefault();
        e.stopPropagation();
        move(anchor(e.clientX, e.clientY), e.altKey ? 0.5 : 2);
        return;
      }
      const hand =
        e.button === 1 ||
        (e.button === 0 &&
          (view.classList.contains("hand") || e.target === view));
      if (!hand || busy() || pan) return;
      e.preventDefault();
      e.stopPropagation();
      view.setPointerCapture(e.pointerId);
      pan = { id: e.pointerId, start: anchor(e.clientX, e.clientY) };
      view.classList.add("panning");
    },
    true,
  );
  view.addEventListener(
    "pointermove",
    (e) => {
      if (touches.has(e.pointerId)) {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (!pinch) return;
        e.stopPropagation();
        const f = fingers();
        move(pinch.start, f.d / pinch.d, f.x, f.y);
      } else if (pan?.id === e.pointerId) {
        move(pan.start, 1, e.clientX, e.clientY);
      }
    },
    true,
  );
  function end(e) {
    if (touches.delete(e.pointerId) && pinch) {
      e.stopPropagation();
      if (touches.size >= 2) startPinch();
      else pinch = null;
    }
    if (pan?.id === e.pointerId) {
      pan = null;
      view.classList.remove("panning");
    }
  }
  view.addEventListener("pointerup", end, true);
  view.addEventListener("pointercancel", end, true);
  window.addEventListener("blur", () => {
    if (touches.size) cancelEdit();
    touches.clear();
    pan = pinch = gesture = null;
    view.classList.remove("panning", "hand", "magnify");
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") view.classList.remove("hand");
    if (e.code === "KeyZ") view.classList.remove("magnify");
  });
  window.addEventListener("keydown", (e) => {
    if (!enabled()) return;
    if (
      busy() ||
      pan ||
      touches.size ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.target.matches("input,select")
    )
      return;
    if (e.code === "Space" || e.code === "KeyZ") {
      e.preventDefault();
      view.classList.add(e.code === "Space" ? "hand" : "magnify");
      return;
    }
    if (e.shiftKey && e.code === "Digit2") {
      const selected = selection();
      if (!selected) return;
      const [l, t, r, b] = selected;
      const scale = Math.min(
        (view.clientWidth - 88) / (width * (r - l)),
        (view.clientHeight - 100) / (height * (b - t)),
      );
      const next = clamp(zoom * scale, 0.1, 16);
      dx = ((1 - l - r) * width * next) / (2 * zoom);
      dy = ((1 - t - b) * height * next) / (2 * zoom);
      zoom = next;
      resize();
      return;
    }
    const fit = e.shiftKey && e.code === "Digit1";
    if (!fit && !["0", "=", "+", "-"].includes(e.key)) return;
    e.preventDefault();
    if (fit || e.key === "0") {
      reset();
      resize();
    } else {
      const box = view.getBoundingClientRect();
      move(
        anchor(box.left + box.width / 2, box.top + box.height / 2),
        e.key === "-" ? 0.8 : 1.25,
      );
    }
  });
  return {
    get zoom() {
      return zoom;
    },
    position,
    fit,
    stop,
    reset,
  };
}
