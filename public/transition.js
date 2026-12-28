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

// The sheet changes content and height in the same render. Keep a short-lived
// visual copy of just the visible controls so the live layout can resize once.
function captureDock() {
  const tools = document.getElementById("toolRow");
  if (!tools) return;
  const film = document.getElementById("film");
  const primary = document.querySelector(".primary-action");
  const start = film.getBoundingClientRect();
  const button = primary.getBoundingClientRect();
  const ghost = document.createElement("div");
  ghost.className = "dock-flight";
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.top = start.top + "px";
  const snapshot = (el, parent) => {
    if (el.id === "style" && !el.hidden) {
      const fragment = document.createDocumentFragment();
      for (const child of el.children) {
        if (child.tagName === "LABEL") continue;
        const node = snapshot(child, parent);
        if (node) fragment.append(node);
      }
      return fragment;
    }
    const rect = el.getBoundingClientRect();
    if (
      !rect.width ||
      !rect.height ||
      rect.right <= 0 ||
      rect.left >= innerWidth ||
      rect.bottom <= parent.top ||
      rect.top >= parent.bottom
    )
      return;
    const icon = el instanceof SVGElement;
    const copy = el.cloneNode(icon);
    copy.removeAttribute("id");
    const style = getComputedStyle(el);
    for (const key of [
      "display",
      "background",
      "border",
      "borderRadius",
      "boxShadow",
      "color",
      "font",
      "lineHeight",
      "padding",
      "gap",
      "alignItems",
      "justifyContent",
      "opacity",
      "objectFit",
      "overflow",
      "fill",
      "stroke",
      "strokeWidth",
      "strokeLinecap",
      "strokeLinejoin",
      "appearance",
    ])
      copy.style[key] = style[key];
    Object.assign(copy.style, {
      position: "absolute",
      margin: "0",
      boxSizing: "border-box",
      left: rect.x - parent.x + "px",
      top: rect.y - parent.y + "px",
      width: rect.width + "px",
      height: rect.height + "px",
      transition: "none",
      animation: "none",
      transform: "none",
    });
    if (icon && el.parentElement.matches("#toolRow button"))
      copy.style.position = "static";
    if (el instanceof HTMLCanvasElement)
      copy.getContext("2d").drawImage(el, 0, 0);
    else if (el instanceof HTMLSelectElement) copy.append(new Option(el.value));
    else if (!icon) {
      for (const child of el.childNodes) {
        const node =
          child.nodeType === Node.TEXT_NODE
            ? child.cloneNode()
            : child.nodeType === Node.ELEMENT_NODE && snapshot(child, rect);
        if (node) copy.append(node);
      }
    }
    return copy;
  };
  for (const source of [film, tools]) {
    const copy = snapshot(source, {
      x: 0,
      y: start.top,
      top: start.top,
      bottom: innerHeight,
    });
    if (copy) ghost.append(copy);
  }
  return (animate, settle) => {
    const delta = start.top - film.getBoundingClientRect().top;
    const target = primary.getBoundingClientRect();
    const editor = document.getElementById("editor");
    editor.classList.add("switching");
    editor.append(ghost);
    const shift = (dy) => ({ transform: `translateY(${dy}px)` });
    const fade = [{ opacity: 0 }, { opacity: 1 }];

    animate(ghost, [shift(0), shift(-delta)], settle);
    animate(ghost, [...fade].reverse(), { duration: 145, easing: "ease-in" });
    for (const el of [film, tools])
      animate(el, [shift(delta), shift(0)], settle);
    for (const el of [
      film.firstElementChild,
      document.getElementById("thumbs"),
      tools,
    ])
      animate(el, fade, { delay: 105, duration: 230 });
    // In landscape only the editor shares its bottom row with the tools.
    // Keep the departing button at its original width instead of stretching text.
    if (button.width !== target.width)
      primary.style.setProperty("--departing-width", button.width + "px");
    return () => {
      primary.style.removeProperty("--departing-width");
      ghost.remove();
      editor.classList.remove("switching");
    };
  };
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
  const dock = captureDock();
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
  const outlines =
    entering && document.getElementById("overlay").cloneNode(true);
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
    const lead = entering ? 0 : 220;
    const duration = 360;
    const revealBars = 330;
    const total = entering ? duration + revealBars : lead + duration;
    const glide = "cubic-bezier(.3,.08,.16,1)";

    // Only the small controls get a little bounce.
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
    const restoreDock = dock?.(
      (el, keys, options) =>
        animate(el, keys, { ...options, delay: lead + (options.delay || 0) }),
      { duration, easing: glide },
    );
    // A zoomed page may have the opening panel completely off screen.
    let clearArtwork, artworkMotion;
    if (!intersects(crop, frame) || !intersects(placed, slide)) {
      artworkMotion = animate(view, [{ opacity: 0 }, { opacity: 1 }], {
        duration: entering ? 160 : duration,
        delay: lead,
      });
    } else {
      const layer = document.createElement("div");
      layer.className = "panel-flight";
      layer.setAttribute("aria-hidden", "true");
      const clip = document.createElement("div");
      const art = transitionCrop(overview, panel);
      clip.append(art);
      layer.append(clip);
      // On return the destination stage can be shorter than the old slide.
      const extra = dock ? Math.max(0, slide.bottom - frame.bottom) : 0;
      layer.style.bottom = -extra + "px";
      stage.append(layer);

      const travel = (el, start, end) =>
        animate(el, entering ? [start, end] : [end, start], {
          delay: lead,
          easing: glide,
        });
      const transform = (box) => ({
        transform: `translate(${box.x - frame.x}px,${box.y - frame.y}px) scale(${box.width / art.width},${box.height / art.height})`,
      });
      travel(art, transform(crop), transform(placed));
      const inset = (box) => ({
        clipPath: `inset(${box.top - frame.top}px ${frame.right - box.right}px ${frame.bottom + extra - box.bottom}px ${box.left - frame.left}px)`,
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
      if (outlines) {
        outlines.removeAttribute("id");
        Object.assign(outlines.style, {
          position: "absolute",
          left: paper.style.left,
          top: paper.style.top,
          width: paper.style.width,
          height: paper.style.height,
          overflow: "visible",
          font: "bold 12px system-ui",
        });
        layer.append(outlines);
        animate(outlines, [{ opacity: 1 }, { opacity: 0 }], { duration: 95 });
      }
      animate(
        paper,
        entering
          ? [{ opacity: 1 }, { opacity: 0 }]
          : [{ opacity: 0 }, { opacity: 1 }],
        {
          delay: lead + (entering ? 0 : 125),
          duration: entering ? 150 : 185,
        },
      );
      // Hand off to the real, fully fitted slide before either bar moves.
      const handoff = entering ? duration : total;
      animate(view, [{ opacity: 0 }, { opacity: 1 }], {
        delay: handoff - 90,
        duration: 75,
      });
      artworkMotion = animate(layer, [{ opacity: 1 }, { opacity: 0 }], {
        delay: handoff - 70,
        duration: 70,
        easing: "ease-in",
      });
      clearArtwork = () => {
        layer.remove();
        art.remove();
        paper.remove();
      };
    }
    const profile = document.getElementById("profile");
    const social = document.getElementById("social");
    const controls = entering ? visibleControls() : outgoingControls;
    for (const control of controls) {
      animate(
        control,
        entering
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [{ opacity: 1 }, { opacity: 0 }],
        entering ? { delay: total - 180, duration: 155 } : { duration: 105 },
      );
    }

    // Leave a short empty beat between the two distinct actions.
    const swapAction = (edit, preview, primary = false) => {
      const outgoing = document.getElementById(entering ? edit : preview);
      const incoming = document.getElementById(entering ? preview : edit);
      outgoing.classList.add("leaving");
      outgoing.inert = true;
      incoming.inert = true;
      // Clip the moving button at a fixed baseline, including in landscape
      // where the outgoing button can be wider than its new container.
      const atRest = primary
        ? { transform: "translateY(0)", clipPath: "inset(0 0 0%)" }
        : { opacity: 1, transform: "translateY(0) scale(1)" };
      const away = primary
        ? { transform: "translateY(100%)", clipPath: "inset(0 0 100%)" }
        : { opacity: 0, transform: "translateY(-4px) scale(.96)" };
      const exit = animate(outgoing, [atRest, away], {
        duration: primary ? 205 : 125,
        easing: primary ? "cubic-bezier(.45,0,.8,.42)" : "ease-in",
      });
      exit.onfinish = () => {
        incoming.inert = false;
      };
      // Land with the post bars on entry and the returning page on exit.
      const arrival = primary ? (entering ? 410 : 300) : 245;
      animate(incoming, [away, atRest], {
        delay: primary ? total - arrival : 175,
        duration: arrival,
        easing: primary ? "cubic-bezier(.2,.8,.25,1.14)" : spring,
      });
      return () => {
        exit.onfinish = null;
        outgoing.classList.remove("leaving");
        outgoing.inert = incoming.inert = false;
      };
    };
    const restorePrimary = swapAction("next", "save", true);
    const restoreNavigation = swapAction("open", "panels");
    if (!dock && entering) {
      toolbar.inert = true;
      toolbar.style.top = toolsTop + "px";
      toolbar.classList.add("leaving");
    }
    if (!dock) {
      const away = { transform: "translateY(36px)", opacity: 0 };
      const resting = { transform: "translateY(0)", opacity: 1 };
      animate(
        toolbar,
        entering ? [resting, away] : [away, resting],
        entering ? { duration: 145 } : { delay: 285, duration: 230 },
      );
      if (!entering)
        animate(
          document.getElementById("context"),
          [{ opacity: 0 }, { opacity: 1 }],
          { delay: 330, duration: 175 },
        );
    }

    const post = document.getElementById("post");
    const bars = [profile, social, ...controls];
    if (entering ? !dots.hidden : showDots) bars.push(dots);
    // On entry the live post already reserves both bars' final space. Leave
    // everything mounted there, with the opaque page in front of the bars.
    // Only the reverse trip needs a shell because the post has collapsed.
    let restorePost;
    if (entering) {
      post.classList.add("unfolding");
      restorePost = () => post.classList.remove("unfolding");
    } else {
      const shell = document.createElement("div");
      shell.className = "instagram post-flight";
      shell.inert = true;
      shell.classList.toggle("compact", post.classList.contains("compact"));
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
      const markers = bars.map((el) => {
        const marker = document.createComment(el.id);
        el.replaceWith(marker);
        shell.append(el);
        return () => marker.replaceWith(el);
      });
      stage.append(shell);
      restorePost = () => {
        markers.forEach((putBack) => putBack());
        shell.remove();
      };
    }

    const slideBar = (el, distance, inset = 0) => {
      const tucked = {
        transform: `translateY(${distance}px)`,
        clipPath:
          distance > 0
            ? "inset(0 0 100%)"
            : `inset(${-distance - inset}px 0 0)`,
      };
      const resting = {
        transform: "translateY(0)",
        clipPath: `inset(${-inset}px 0 0)`,
      };
      return animate(el, entering ? [tucked, resting] : [resting, tucked], {
        delay: entering ? duration : 0,
        duration: entering ? revealBars : lead,
        easing: entering
          ? "cubic-bezier(.28,.24,.22,1)"
          : "cubic-bezier(.45,0,.7,1)",
      });
    };
    const lowerHeight = social.offsetHeight;
    const headerMotion = slideBar(profile, profile.offsetHeight);
    slideBar(social, -lowerHeight);
    if (bars.includes(dots))
      slideBar(dots, -lowerHeight, dots.offsetTop - social.offsetTop);
    const row = film.firstElementChild.getBoundingClientRect();
    if (
      !dock &&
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
      restoreDock?.();
      if (!dock && entering) {
        toolbar.classList.remove("leaving");
        toolbar.style.removeProperty("top");
        toolbar.inert = false;
      }
      restorePost();
      clearArtwork?.();
      for (const animation of motion) animation.cancel();
      finish = null;
    };
    finish = done;
    (entering ? headerMotion : artworkMotion).onfinish = done;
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

// Capture geometry before refresh replaces the carousel canvas and refits the post.
export function changeFormat(page, list, source, panel, refresh) {
  resetTransition();
  if (reduced.matches || !panel) return refresh();
  const before = page.getBoundingClientRect();
  const first = list.firstElementChild;
  const tile = first.getBoundingClientRect();
  const offset = [list.scrollLeft, list.scrollTop];
  const oldArt = artworkRect(source, panel(), before.width, before.height);
  refresh();
  const after = page.getBoundingClientRect();
  const next = first.getBoundingClientRect();
  if (before.width === after.width && before.height === after.height) return;
  const timing = { duration: 320, easing: "cubic-bezier(.22,.74,.22,1)" };
  const motion = [];
  const play = (el, frames) => motion.push(el.animate(frames, timing));
  const size = (r) => ({ width: r.width + "px", height: r.height + "px" });
  const framed = panel();
  const art = transitionCrop(source, framed);
  const output = document.getElementById("output");
  const place = (box) => ({
    transform: `translate(${box.x}px,${box.y}px) scale(${box.width / art.width},${box.height / art.height})`,
  });
  // Animate the frame independently so the drawing never stretches with it.
  Object.assign(art.style, {
    width: art.width + "px",
    height: art.height + "px",
    transformOrigin: "0 0",
    pointerEvents: "none",
  });
  output.after(art);
  output.style.visibility = "hidden";
  play(page, [size(before), size(after)]);
  play(art, [
    place(oldArt),
    place(artworkRect(source, framed, after.width, after.height)),
  ]);
  const dx = before.x + before.width / 2 - after.x - after.width / 2;
  const dy = before.y + before.height / 2 - after.y - after.height / 2;
  play(page.parentElement, [
    { translate: `${dx}px ${dy}px` },
    { translate: "0 0" },
  ]);
  const horizontal =
    getComputedStyle(list).flexDirection === "row" &&
    getComputedStyle(list).display === "flex";
  const delta = [list.scrollLeft - offset[0], list.scrollTop - offset[1]];
  for (const row of list.children) {
    if (horizontal)
      play(row, [
        { flexBasis: tile.width + "px" },
        { flexBasis: next.width + "px" },
      ]);
    else
      play(row.firstElementChild, [
        { height: tile.height + "px" },
        { height: next.height + "px" },
      ]);
    if (delta[0] || delta[1])
      play(row, [
        { translate: `${delta[0]}px ${delta[1]}px` },
        { translate: "0 0" },
      ]);
  }
  const input = new AbortController();
  const done = () => {
    input.abort();
    motion[0].onfinish = null;
    for (const animation of motion) animation.cancel();
    art.remove();
    output.style.removeProperty("visibility");
    finish = null;
  };
  finish = done;
  motion[0].onfinish = done;
  for (const event of [
    "pointerdown",
    "wheel",
    "keydown",
    "resize",
    "gesturestart",
  ])
    window.addEventListener(event, done, {
      capture: true,
      passive: true,
      signal: input.signal,
    });
}

// Keep a selection change alive across the pointer-down and pointer-up paints.
let selectedPanel, selectedAt;
export function paintOutlines(svg, html, selection) {
  const changed = selection !== selectedPanel;
  const old = changed && svg.querySelector(".handles");
  svg.innerHTML = `<g class="outlines">${html}</g>`;
  selectedPanel = selection;
  if (reduced.matches) return;
  if (changed) selectedAt = performance.now();
  const elapsed = performance.now() - selectedAt;
  if (old) {
    const ghost = svg.cloneNode(false);
    ghost.removeAttribute("id");
    ghost.classList.add("old-handles");
    ghost.setAttribute("aria-hidden", "true");
    ghost.append(old);
    svg.after(ghost);
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 125,
    }).onfinish = () => ghost.remove();
  }
  if (selection && elapsed < 190) {
    const handles = svg.querySelector(".handles");
    handles?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 190,
      delay: -elapsed,
      easing: "ease-out",
    });
    for (const knob of handles?.querySelectorAll(
      "[data-point] circle:first-child, [data-edge] rect",
    ) || [])
      knob.animate([{ scale: ".35" }, { scale: "1" }], {
        duration: 190,
        delay: -elapsed,
        easing: "cubic-bezier(.2,.8,.3,1.3)",
      });
  }
}

export function removeWithMotion(list, svg, index, remove) {
  if (reduced.matches) return remove();
  const rows = Array.from(list.children);
  const positions = rows.map((row) => row.getBoundingClientRect());
  const deleted = rows[index];
  const tile = positions[index];
  const outline = svg.querySelector(`.outlines [data-index="${index}"]`);
  const visible = list.getBoundingClientRect();
  const ghost = deleted.querySelector("canvas");
  const bounds = ghost.getBoundingClientRect();
  deleted.remove();
  remove();
  const destinations = Array.from(list.children, (row) =>
    row.getBoundingClientRect(),
  );
  const shrink = (el) => {
    el.style.pointerEvents = "none";
    el.animate(
      [
        { opacity: 1, scale: "1" },
        { opacity: 0, scale: ".72" },
      ],
      { duration: 175, easing: "ease-in" },
    ).onfinish = () => el.remove();
  };
  if (outline) {
    outline.removeAttribute("data-index");
    outline.style.transformBox = "fill-box";
    outline.style.transformOrigin = "center";
    svg.append(outline);
    shrink(outline);
  }
  if (
    visible.height &&
    tile.bottom > visible.top &&
    tile.top < visible.bottom &&
    tile.right > visible.left &&
    tile.left < visible.right
  ) {
    Object.assign(ghost.style, {
      position: "fixed",
      left: bounds.left + "px",
      top: bounds.top + "px",
      width: bounds.width + "px",
      height: bounds.height + "px",
      objectFit: "contain",
      background: "white",
      borderRadius: "6px",
      zIndex: 4,
      clipPath: `inset(${Math.max(0, visible.top - bounds.top)}px ${Math.max(0, bounds.right - visible.right)}px ${Math.max(0, bounds.bottom - visible.bottom)}px ${Math.max(0, visible.left - bounds.left)}px)`,
    });
    document.body.append(ghost);
    shrink(ghost);
  }
  positions.splice(index, 1);
  destinations.forEach((rect, i) => {
    const x = positions[i].left - rect.left,
      y = positions[i].top - rect.top;
    if (x || y)
      list.children[i].animate(
        [{ translate: `${x}px ${y}px` }, { translate: "0 0" }],
        {
          duration: 240,
          delay: 65,
          fill: "backwards",
          easing: "cubic-bezier(.2,.8,.2,1)",
        },
      );
  });
}
