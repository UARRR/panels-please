import { bounds } from "./geometry.js";
import { artworkRect } from "./render.js?v=3";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let finish;

export function resetTransition() {
  finish?.();
}
// Use the detection raster for motion only. The final slide uses the scan.
function transitionCrop(image, panel) {
  const [l, t, r, b] = bounds(panel.points);
  const art = document.createElement("canvas");
  const sw = image.width,
    sh = image.height;
  const w = sw * (r - l),
    h = sh * (b - t);
  // Rasterize just the polygon, bounded independently of scan size and zoom.
  const density = Math.min(1, 1350 / Math.max(w, h));
  art.width = Math.max(1, Math.round(w * density));
  art.height = Math.max(1, Math.round(h * density));
  const ctx = art.getContext("2d");
  ctx.scale(art.width / w, art.height / h);
  ctx.translate(-l * sw, -t * sh);
  for (const [x, y] of panel.points) ctx.lineTo(x * sw, y * sh);
  ctx.clip();
  ctx.drawImage(image, l * sw, t * sh, w, h, l * sw, t * sh, w, h);
  return art;
}

// Capture the old layout, then measure the destination after the synchronous
// mode change. Keep outgoing controls out of the destination's layout.
export function transitionPanel({
  entering,
  panel,
  image,
  overview,
  page,
  view,
}) {
  finish?.();
  if (!panel || reduced.matches) return;
  const stage = view.parentElement;
  const toolbar = document.getElementById("canvasTools");
  const toolsTop = entering ? toolbar.offsetTop : 0;
  const visibleControls = () =>
    ["prevSlide", "nextSlide", "badge"]
      .map((id) => document.getElementById(id))
      .filter((el) => !el.hidden);
  const outgoingControls = entering ? [] : visibleControls();
  const dots = document.getElementById("dots");
  const showDots = !dots.hidden;
  const before = page.getBoundingClientRect();
  const film = document.getElementById("thumbs");
  const oldRow = film.firstElementChild.getBoundingClientRect();
  return () => {
    const after = page.getBoundingClientRect();
    const sheet = entering ? before : after,
      slide = entering ? after : before;
    const frame = stage.getBoundingClientRect();
    const [l, t, r, b] = bounds(panel.points);
    const crop = {
      x: sheet.x + sheet.width * l,
      y: sheet.y + sheet.height * t,
      width: sheet.width * (r - l),
      height: sheet.height * (b - t),
    };
    const placed = artworkRect(image, panel, slide.width, slide.height);
    placed.x += slide.x;
    placed.y += slide.y;
    const intersects = (a, b) =>
      a.x + a.width > b.x &&
      b.x + b.width > a.x &&
      a.y + a.height > b.y &&
      b.y + b.height > a.y;
    const motion = [];
    const duration = 420;
    // Keep overshoot modest even when a zoomed scan travels a long way.
    const spring = "cubic-bezier(.22,.82,.31,1.13)";
    const timing = {
      duration,
      easing: "cubic-bezier(.22,.75,.18,1)",
      fill: "both",
    };
    const animate = (el, keys, options = {}) => {
      const animation = el.animate(keys, { ...timing, ...options });
      motion.push(animation);
      return animation;
    };
    // A zoomed page may have the opening panel completely off screen.
    let clearArtwork;
    if (!intersects(crop, frame) || !intersects(placed, slide)) {
      animate(view, [{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
    } else {
      const layer = document.createElement("div");
      layer.className = "panel-flight";
      layer.setAttribute("aria-hidden", "true");
      const clip = document.createElement("div");
      const art = transitionCrop(overview, panel);
      clip.append(art);
      layer.append(clip);
      stage.append(layer);

      const travel = (el, start, end) =>
        animate(el, entering ? [start, end] : [end, start]);
      const transform = (box) => ({
        transform: `translate(${box.x - frame.x}px,${box.y - frame.y}px) scale(${box.width / art.width},${box.height / art.height})`,
      });
      const [from, to] = entering ? [crop, placed] : [placed, crop];
      const travelDistance = Math.max(
        Math.abs(from.x - to.x),
        Math.abs(from.y - to.y),
        Math.abs(from.width - to.width),
        Math.abs(from.height - to.height),
      );
      animate(art, [transform(from), transform(to)], {
        easing:
          travelDistance > 700 ? "cubic-bezier(.22,.82,.31,1.045)" : spring,
      });
      const inset = (box) => ({
        clipPath: `inset(${box.top - frame.top}px ${frame.right - box.right}px ${frame.bottom - box.bottom}px ${box.left - frame.left}px)`,
      });
      travel(clip, inset(sheet), inset(slide));

      // Keep the rest of the scan on its own layer. Cut out the moving
      // polygon so the same drawing never appears in two places.
      const paper = overview;
      const hole = panel.points.map(([x, y]) => `${100 * x}% ${100 * y}%`);
      Object.assign(paper.style, {
        left: sheet.x - frame.x + "px",
        top: sheet.y - frame.y + "px",
        width: sheet.width + "px",
        height: sheet.height + "px",
        clipPath: `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${hole.join(",")},${hole[0]})`,
      });
      clip.prepend(paper);
      animate(
        paper,
        entering
          ? [{ opacity: 1 }, { opacity: 0 }]
          : [{ opacity: 0 }, { opacity: 1 }],
        {
          delay: entering ? 0 : 175,
          duration: entering ? 150 : 185,
        },
      );
      // The white moving frame conceals the final render until it lines up.
      animate(view, [{ opacity: 0 }, { opacity: 1 }], {
        delay: entering ? 95 : 250,
        duration: entering ? 240 : 175,
      });
      animate(layer, [{ opacity: 1 }, { opacity: 0 }], {
        delay: duration - 70,
        duration: 70,
        easing: "ease-in",
      });
      clearArtwork = () => {
        layer.remove();
        art.remove();
        paper.remove();
      };
    }
    // Exit promptly, then let the incoming controls settle with the artwork.
    const slideBar = (el, incoming, distance) => {
      const resting = { transform: "translateY(0)", opacity: 1 };
      const away = { transform: `translateY(${distance}px)`, opacity: 0 };
      return animate(
        el,
        incoming ? [away, resting] : [resting, away],
        incoming
          ? { delay: 95, duration: 325, easing: spring }
          : { duration: 155, easing: "cubic-bezier(.4,0,.8,.5)" },
      );
    };

    const profile = document.getElementById("profile");
    const social = document.getElementById("social");
    const controls = entering ? visibleControls() : outgoingControls;
    for (const control of controls) {
      animate(
        control,
        entering
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [{ opacity: 1 }, { opacity: 0 }],
        entering ? { delay: 205, duration: 170 } : { duration: 120 },
      );
    }

    // Leave a short empty beat between the two distinct actions.
    const swapAction = (edit, preview, offset) => {
      const outgoing = document.getElementById(entering ? edit : preview);
      const incoming = document.getElementById(entering ? preview : edit);
      outgoing.classList.add("leaving");
      outgoing.inert = true;
      incoming.inert = true;
      const atRest = { opacity: 1, transform: "translateY(0) scale(1)" };
      const away = {
        opacity: 0,
        transform: `translateY(${offset}px) scale(.96)`,
      };
      const exit = animate(outgoing, [atRest, away], {
        duration: 125,
        easing: "ease-in",
      });
      exit.onfinish = () => {
        incoming.inert = false;
      };
      animate(incoming, [away, atRest], {
        delay: 175,
        duration: 245,
        easing: spring,
      });
      return () => {
        exit.onfinish = null;
        outgoing.classList.remove("leaving");
        outgoing.inert = incoming.inert = false;
      };
    };
    const restorePrimary = swapAction("next", "save", 12);
    const restoreNavigation = swapAction("open", "panels", -8);
    let restore;
    if (entering) {
      toolbar.inert = true;
      toolbar.style.top = toolsTop + "px";
      toolbar.classList.add("leaving");
      restore = () => {
        toolbar.classList.remove("leaving");
        toolbar.style.removeProperty("top");
        toolbar.inert = false;
      };
    } else {
      // The post has already collapsed into the editor. Keep its bars at
      // their previous coordinates, independent of the returning page fade.
      const shell = document.createElement("div");
      shell.className = "instagram post-flight";
      shell.inert = true;

      shell.classList.toggle(
        "compact",
        document.getElementById("post").classList.contains("compact"),
      );
      shell.style.setProperty(
        "--post-scale",
        view.style.getPropertyValue("--post-scale"),
      );
      Object.assign(shell.style, {
        left: slide.left - frame.left + "px",
        top: slide.top - frame.top + "px",
        width: slide.width + "px",
        height: slide.height + "px",
      });
      const bars = [profile, social, ...controls];
      if (showDots) bars.push(dots);
      const markers = bars.map((el) => {
        const marker = document.createComment(el.id);
        el.replaceWith(marker);
        shell.append(el);
        return () => marker.replaceWith(el);
      });
      stage.append(shell);
      restore = () => {
        markers.forEach((putBack) => putBack());
        shell.remove();
      };
      animate(
        document.getElementById("context"),
        [{ opacity: 0 }, { opacity: 1 }],
        {
          delay: 185,
          duration: 175,
        },
      );
    }
    const toolsMotion = slideBar(toolbar, !entering, 76);
    const profileMotion = slideBar(profile, entering, -52);
    slideBar(social, entering, 52);
    slideBar(dots, entering, 52);
    const row = film.firstElementChild.getBoundingClientRect();
    if (
      row.height &&
      oldRow.height &&
      Math.abs(oldRow.y - row.y) < row.height * 1.5
    )
      animate(
        film,
        [{ translate: `0 ${oldRow.y - row.y}px` }, { translate: "0 0" }],
        { duration: 395, easing: spring },
      );

    const input = new AbortController();
    const done = () => {
      input.abort();
      restorePrimary();
      restoreNavigation();
      restore();
      clearArtwork?.();
      for (const animation of motion) animation.cancel();
      finish = null;
    };
    finish = done;
    (entering ? profileMotion : toolsMotion).onfinish = done;
    for (const event of [
      "pointerdown",
      "wheel",
      "keydown",
      "gesturestart",
      "resize",
    ])
      window.addEventListener(event, done, {
        capture: true,
        passive: true,
        signal: input.signal,
      });
  };
}
