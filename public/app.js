import { installTip } from "./install.js?v=2";
import { readLayout, slideSize } from "./layout.js?v=2";
import { mobileDock, mobileSort } from "./mobile.js?v=2";
import { detect as detectPanels } from "./detector.js";
import { createCarousel, snapSlide } from "./carousel.js?v=2";
import { isBox, resizeBox, features } from "./editing.js?v=2";
import {
  bounds,
  clamp,
  rect,
  ordered,
  valid,
  mergeOutline,
} from "./geometry.js";
import { canvasNavigation } from "./navigation.js?v=4";
import {
  transitionPanel,
  resetTransition,
  changeFormat,
  paintOutlines,
  removeWithMotion,
} from "./transition.js?v=3";
import { shareSlides } from "./share.js?v=2";
import { exportStatus } from "./export-status.js";
import { render, renderExport, framedSlide, defaultPadding } from "./render.js?v=4";
import { downloadZip } from "./client-zip.js";
const $ = (id) => document.getElementById(id);
const editor = $("editor"),
  view = $("view"),
  page = $("page"),
  svg = $("overlay"),
  image = $("image"),
  context = $("context");
const mobile = matchMedia("(max-width:759px),(max-height:510px)");

// Match Theme.panelColor in the iOS editor, indexed by reading order.
const palette = [
  "#007aff",
  "#ff9500",
  "#34c759",
  "#af52de",
  "#ff2d55",
  "#32ade6",
  "#ffcc00",
  "#00c7be",
  "#5856d6",
  "#ff3b30",
];
const panelColor = (i) => palette[i % palette.length];
const icons = {
  open: "M6 6l12 12M18 6 6 18",
  panels: "M20 12H4m7-7-7 7 7 7",
  prevSlide: "M15 5l-7 7 7 7",
  nextSlide: "M9 5l7 7-7 7",
  reset: "M3 4v6h6M3 10a9 9 0 1 1 2 8",
  save: "M12 3v13m-6-6 6 6 6-6M4 16v5h16v-5",
  select: "M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4",
  draw: "M3 3h18v18H3zM7 12h10M12 7v10",

  slidesTab: "M3 3h14v14H3zM7 21h14V7",
  editPanel: "M3 21l2-6L17 3l4 4L9 19zM14 6l4 4",
  undo: "M8 4 3 9l5 5M3 9h12a6 6 0 0 1 0 12h-4",
  redo: "M16 4l5 5-5 5M21 9H9a6 6 0 0 0 0 12h4",
  polygon: "M3 6l10-4 8 8-4 10-13 1z",
  remove: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15",
};
icons.single = icons.save;
for (const [id, d] of Object.entries(icons)) {
  const el = $(id) || document.querySelector("[data-tool=" + id + "]");
  el.insertAdjacentHTML(
    "afterbegin",
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + d + '"/></svg>',
  );
  el.title = el.getAttribute("aria-label") || el.textContent;
}
const fresh = () => ({
  panels: [],
  outlines: [],
  index: 0,
  format: "3:4",
  padding: defaultPadding,
  width: 2160,
  height: 2880,
});
const panel = (p) => ({
  points: isBox(p) ? rect(...bounds(p)) : p,
  x: 0,
  y: 0,
  scale: 100,
});
let state = fresh(),
  undo = [],
  redo = [],
  tool = "select",
  preview = false,
  points = [],
  drag,
  worker,
  findingTimer,
  sourceName,
  timeout,
  loading = false;
const current = () => state.panels[state.index];
function notice(msg, delay = 3000) {
  clearTimeout(timeout);
  $("notice").hidden = !msg;
  $("notice").textContent = msg;
  if (delay) timeout = setTimeout(() => ($("notice").hidden = true), delay);
}

let home;
if (document.documentElement.classList.contains("installed")) {
  const {library} = await import("./library.js?v=4");
  $("appTemplate").replaceWith($("appTemplate").content);
  home = library({
    load, notice,
    snapshot: () => worker ? null : { ...state, preview, hasSelection },
  });
}

let second = null,
  hasSelection = false,
  guides = [],
  sourceFeatures,
  overview,
  selectedPoint = null,
  hover = -1,
  inspecting = -1;
const sheet = mobileDock(
  mobile,
  () => state.index,
  () => {
    if (!editor.hidden) actions();
  },
);
function cancelDetection() {
  clearTimeout(findingTimer);
  if (worker) {
    worker.terminate();
    worker = null;
    notice("");
  }
}
function checkpoint(previous = structuredClone(state)) {
  cancelDetection();
  undo.push(previous);
  if (undo.length > 80) undo.shift();
  redo = [];
}
function historyMove(from, to) {
  if (!from.length) return;
  cancelDetection();
  to.push(state);
  const next = from.pop();
  const restore = () => {
    state = next;
    setTool(preview && current() ? "preview" : "select", false);
    refresh();
  };
  if (preview && next.width * state.height !== state.width * next.height)
    updateFrame(restore);
  else restore();
}
$("undo").onclick = () => historyMove(undo, redo);
$("redo").onclick = () => historyMove(redo, undo);
function detect(layout, saved) {
  cancelDetection();
  findingTimer = setTimeout(() => notice("Finding panels…", 0), 450);
  const canvas = document.createElement("canvas"),
    k = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * k));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  overview = canvas;
  sourceFeatures = features(data);
  if (saved) {
    cancelDetection();
    const { preview: resumePreview, hasSelection: selected, ...restored } = saved;
    state = { ...fresh(), ...restored };
    hasSelection = selected;
    setTool(resumePreview && current() ? "preview" : "select", false);
    refresh();
    return;
  }
  if (layout) return applyLayout(layout);
  function applyDetection(data) {
    cancelDetection();
    if (data.length) {
      state.outlines = data;
      state.panels = ordered(data).map(panel);
      state.index = 0;
      setTool("select", false);
      clearSelection();
      revealPanels();
    } else {
      setTool("draw");
      notice("No panels found. Drag to draw a panel.");
    }
  }
  function retryLocally() {
    cancelDetection();
    try {
      // The original pixel buffer may have been transferred to the worker.
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      applyDetection(detectPanels(pixels));
    } catch (error) {
      console.error(error);
      setTool("draw");
      notice("Detection unavailable. Draw panels.");
    }
  }
  try {
    const job = new Worker("./worker.js?v=2", { type: "module" });
    worker = job;
    job.onmessage = ({ data }) => {
      if (worker === job) applyDetection(data);
    };
    job.onerror = job.onmessageerror = () => {
      if (worker === job) retryLocally();
    };
    // Preserve the message format used by cached versions of the worker.
    job.postMessage({ image: data, mode: "auto" }, [data.data.buffer]);
  } catch {
    retryLocally();
  }
}
// Share one timeline across the outline and thumbnail for each reading position.
const panelReveals = new Set();
function stopPanelReveal() {
  for (const animation of panelReveals) animation.cancel();
  panelReveals.clear();
}
function revealPanels() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const entrance = page
    .getAnimations()
    .find((animation) => animation.id === "comic-entry");
  const lead = entrance ? Math.max(0, 220 - entrance.currentTime) : 0;
  // Limit the total stagger on long comics.
  const step = Math.min(55, 330 / Math.max(1, state.panels.length - 1));
  const rows = $("thumbs").children;
  for (const outline of svg.querySelectorAll("[data-index]")) {
    const index = Number(outline.dataset.index);
    const timing = {
      delay: lead + index * step,
      duration: 190,
      easing: "cubic-bezier(.2,.75,.2,1)",
      fill: "backwards",
    };
    const pair = [
      outline.animate([{ opacity: 0 }, { opacity: 1 }], timing),
      rows[index].animate(
        [
          { opacity: 0, translate: "0 5px" },
          { opacity: 1, translate: "0 0" },
        ],
        timing,
      ),
    ];
    for (const animation of pair) {
      panelReveals.add(animation);
      animation.onfinish = () => panelReveals.delete(animation);
    }
  }
}
async function leaveComic() {
  if (editor.inert || loading) return;
  editor.inert = true;
  try {
    if (await home.leave()) closePage();
  } finally {
    editor.inert = false;
  }
}
function closePage() {
  tip?.reset();
  navigation.stop();
  cancelAnimationFrame(paintFrame);
  paintFrame = null;
  stopPanelReveal();
  cancelDetection();
  URL.revokeObjectURL(image.src);
  image.removeAttribute("src");
  editor.hidden = true;
  $("welcome").hidden = false;
  state = fresh();
  sourceFeatures = null;
  hasSelection = false;
  overview = null;
  carousel.reset();
  resetTransition();
  svg.replaceChildren();
  undo = [];
  redo = [];
  sheet(null);
  $("thumbs").replaceChildren();
  thumbnailCache.delete($("avatar"));
  notice("");
}
$("open").onclick = () => {
  if (home) return leaveComic();
  if (confirm("Close this comic and discard its edits?")) closePage();
};
// Animate from the visible part of the drop area, including on scrolled phones.
function revealEditor(origin) {
  const box = page.getBoundingClientRect();
  const dx = origin.x - box.left - box.width / 2;
  const dy = origin.y - box.top - box.height / 2;
  const easing = "cubic-bezier(.2,.75,.2,1)";
  const entrance = page.animate(
    [
      { opacity: 0, translate: `${dx}px ${dy}px`, scale: 0.78 },
      { opacity: 1, translate: "0px 0px", scale: 1 },
    ],
    { id: "comic-entry", duration: 360, easing },
  );
  // End the visual offset before any input is mapped to page coordinates.
  const input = new AbortController();
  for (const type of ["pointerdown", "wheel", "keydown", "gesturestart"])
    window.addEventListener(type, () => entrance.finish(), {
      capture: true,
      passive: true,
      signal: input.signal,
    });
  entrance.onfinish = entrance.oncancel = () => input.abort();
  const controls = mobile.matches
    ? [$("top"), $("film"), editor.querySelector(".actions")]
    : [editor.querySelector("header")];
  for (const el of controls)
    el.animate(
      [
        { opacity: 0, translate: mobile.matches ? "0 6px" : "-16px 0" },
        { opacity: 1, translate: "0 0" },
      ],
      { duration: 240, delay: 60, fill: "backwards", easing },
    );
}
let exampleRequest;
async function load(file, layout, draft) {
  if (!file || loading || editor.inert) return;
  if (!["image/jpeg", "image/webp", "image/png"].includes(file.type))
    return notice("Choose a PNG, JPEG or WebP image.");
  if (!home && !editor.hidden && !confirm("Replace this comic and discard its edits?"))
    return;
  exampleRequest?.abort();
  const entering =
    editor.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  loading = true;
  const url = URL.createObjectURL(file),
    test = new Image();
  try {
    test.src = url;
    await test.decode();
    if (layout) {
      try {
        layout = readLayout(layout, test.naturalWidth, test.naturalHeight);
      } catch (error) {
        URL.revokeObjectURL(url);
        return notice(error.message);
      }
    }
    if (!editor.hidden) {
      if (home && !await home.leave()) {
        URL.revokeObjectURL(url);
        return;
      }
      closePage();
    }
    sourceName = file.name.replace(/\.[^.]*$/, "") || "comic";
    image.src = url;
    await image.decode();
    let origin;
    if (entering) {
      const area = $(home ? "chooseComic" : "importChoices").getBoundingClientRect();
      origin = {
        x: area.left + area.width / 2,
        y: (Math.max(0, area.top) + Math.min(innerHeight, area.bottom)) / 2,
      };
      await $(home ? "appHome" : "start").animate(
        [
          { opacity: 1, scale: 1 },
          { opacity: 0, scale: 0.975 },
        ],
        { duration: 120, easing: "ease-in" },
      ).finished;
    }
    $("welcome").hidden = true;
    editor.hidden = false;
    navigation.reset();
    setTool("select");
    if (mobile.matches && innerHeight > 600) sheet("slides", false);
    detect(layout, draft?.state);
    home?.start(file, image, draft);
    tip?.opened();
    if (origin) revealEditor(origin);
  } catch (err) {
    URL.revokeObjectURL(url);
    notice("Could not open this image. Try another PNG or JPEG.");
    console.error(err);
  } finally {
    loading = false;
  }
}
$("importChoices").onclick = () => $("file").click();
$("tryExample").onclick = async (event) => {
  event.stopPropagation();
  if (loading || exampleRequest) return;
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = "Loading…";
  exampleRequest = new AbortController();
  try {
    const response = await fetch("./example.png", {
      signal: exampleRequest.signal,
    });
    if (!response.ok) throw new Error(response.statusText);
    const blob = await response.blob();
    if (exampleRequest.signal.aborted) return;
    exampleRequest = null;
    await load(new File([blob], "example.png", { type: "image/png" }));
  } catch (error) {
    if (error.name !== "AbortError")
      notice("Couldn’t load the sample comic. Please try again.");
  } finally {
    exampleRequest = null;
    button.textContent = "Try it out";
    button.disabled = false;
  }
};
function applyLayout(layout) {
  stopPanelReveal();
  cancelDetection();
  const { panels, ratio } = layout;
  state = {
    ...fresh(),
    ...slideSize(ratio),
    padding: layout.padding ?? defaultPadding,
    panels,
    outlines: structuredClone(panels.map((p) => p.points)),
    format: [...$("format").options].some((o) => o.value === ratio)
      ? ratio
      : "Custom",
  };
  hover = inspecting = -1;
  setTool("select", false);
  clearSelection();
  notice(
    panels.length ? "Layout imported" : "Empty layout. Draw a panel to start.",
  );
}
async function openFiles(files) {
  if (!files.length || loading || editor.inert) return;
  const json = files.filter((f) => /\.json$/i.test(f.name));
  const images = files.filter((f) => !json.includes(f));
  if (json.length > 1 || images.length > 1)
    return notice("Choose one image and an optional layout JSON.");
  if (!json.length) return load(images[0]);
  if (!images.length && editor.hidden)
    return notice("Open the matching image with its layout JSON.");
  const source = image.src;
  try {
    if (json[0].size > 32 * 1024 * 1024)
      throw Error("Layout file is too large.");
    const layout = JSON.parse(await json[0].text());
    if (!layout || typeof layout !== "object") throw Error("Invalid layout.");
    if (loading || editor.inert || image.src !== source) return;
    if (images.length) return load(images[0], layout);
    const checked = readLayout(layout, image.naturalWidth, image.naturalHeight);
    checkpoint();
    applyLayout(checked);
  } catch (e) {
    notice(e instanceof SyntaxError ? "Invalid layout JSON." : e.message);
  }
}
$("file").onchange = (e) => {
  openFiles([...e.target.files]);
  e.target.value = "";
};
window.ondragover = (e) => {
  e.preventDefault();
  if (e.dataTransfer.types.includes("Files"))
    document.body.classList.add("drag");
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove("drag");
};
window.ondrop = (e) => {
  e.preventDefault();
  document.body.classList.remove("drag");
  openFiles([...e.dataTransfer.files]);
};
window.onpaste = (e) => load(e.clipboardData.files[0]);

const hints = {
  select: "",
  draw: "Drag to draw a rectangular panel.",
  polygon: "Tap corners, then the first point to close.",
  preview: "",
};
let panelSheet;
function setTool(t, update = true) {
  if (t === "preview" && !current()) return;
  const switching = preview !== (t === "preview");
  const index = preview || (mobile.matches && hasSelection) ? state.index : 0;
  const reveal =
    switching &&
    update &&
    transitionPanel({
      entering: !preview,
      panel: slidePanel(state.panels[index]),
      overview,
      image,
      page,
      view,
    });
  if (switching) navigation.reset();
  if (!preview && t === "preview") {
    state.index = index;
    panelSheet = editor.dataset.sheet;
  }
  preview = t === "preview";
  selectedPoint = null;
  tool = t;
  points = [];
  drag = null;
  guides = [];
  second = null;
  hasSelection = !!current() && (hasSelection || t !== "select");
  if (mobile.matches && (t === "polygon" || t === "draw")) hasSelection = false;
  if (switching && mobile.matches && !preview && update)
    sheet(panelSheet === "grid" ? "slides" : panelSheet, false);
  else if (switching || t !== "select" || !mobile.matches) sheet(null, false);
  if (!switching && mobile.matches && t !== "select") navigation.reset();
  if (update) refresh();
  if (reveal) reveal();
}
document
  .querySelectorAll("[data-tool]")
  .forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$("next").onclick = () => setTool("preview");
$("panels").onclick = () => setTool("select");
function slidePanel(p) {
  return framedSlide(overview, p, state);
}
function drawSlide(canvas, index) {
  render(
    canvas,
    image,
    slidePanel(state.panels[index]),
    state,
    Math.min(1350, Math.round((1600 * state.width) / state.height)),
  );
}
let zoomTimer;
const carousel = createCarousel({
  select(next) {
    closeMenu();
    $("zoomReadout").hidden = true;
    const rows = $("thumbs").children;
    rows[state.index].firstElementChild.setAttribute("aria-pressed", "false");
    choose(next);
    home?.changed();
    rows[next].firstElementChild.setAttribute("aria-pressed", "true");
    rows[next].scrollIntoView({ block: "nearest", inline: "nearest" });
    carousel.update(true, next, state.panels.length);
  },
  key: (i) => JSON.stringify([state.panels[i], state.width, state.height, state.padding]),
  draw: drawSlide,
  warmThumbnails,
  getArtwork: () => (drag ? null : current()),
  transformArtwork(start, scale, dx = 0, dy = 0) {
    const p = current();
    const [x, y] = snapSlide(
      start.x + dx,
      start.y + dy,
      page.clientWidth,
      page.clientHeight,
      !dx && !dy,
    );
    const next = clamp(Math.round(start.scale * scale), 25, 400);
    if (p.scale === next && p.x === x && p.y === y) return;
    if (!start.changed) {
      checkpoint();
      start.changed = true;
      $("undo").disabled = false;
      $("redo").disabled = true;
    }
    if (p.scale !== next) {
      const readout = $("zoomReadout");
      readout.textContent = next + "%";
      readout.hidden = false;
      clearTimeout(zoomTimer);
      zoomTimer = setTimeout(() => (readout.hidden = true), 800);
    }
    Object.assign(p, { scale: next, x, y });
    home?.changed();
    requestPaint();
  },
  finishArtwork() {
    if (paintFrame) paint();
    thumbnails();
  },
});
function clearSelection() {
  selectedPoint = null;
  second = null;
  hasSelection = false;
  refresh();
}
function selected(i) {
  return hasSelection && (state.index === i || second === i);
}
function choose(i, extend = false) {
  selectedPoint = null;
  if (extend && hasSelection && tool === "select" && state.panels[i]) {
    second = i === second || i === state.index ? null : i;
    return;
  }
  second = null;
  if (!state.panels[i]) return;
  state.index = i;
  hasSelection = true;
}
function select(i, extend = false) {
  if (!state.panels[i]) return;
  if (!preview && tool !== "select") setTool("select", false);
  choose(i, extend);
  if (editor.dataset.sheet === "grid") sheet("slides", false);
  refresh();
}
function highlight(i) {
  hover = i;
  for (const el of svg.querySelectorAll("[data-index]"))
    el.classList.toggle("hover", +el.dataset.index === i);
  for (const el of $("thumbs").querySelectorAll("[data-index]"))
    el.classList.toggle("hover", +el.dataset.index === i);
}
function reorder(i, j) {
  if (
    !state.panels[i] ||
    !Number.isInteger(j) ||
    i === j ||
    j < 0 ||
    j >= state.panels.length
  )
    return;
  checkpoint();
  state.panels.splice(j, 0, ...state.panels.splice(i, 1));
  choose(j);
  refresh();
}
// Leave the thumbnail surface scrollable on touch devices.
const filmstrip = $("thumbs");
function updateFilmEdges() {
  if (mobile.matches || editor.hidden) return;
  const { scrollTop, scrollHeight, clientHeight } = filmstrip;
  const film = $("film");
  film.classList.toggle("more-above", scrollTop > 0.5);
  film.classList.toggle(
    "more-below",
    scrollHeight - clientHeight - scrollTop > 0.5,
  );
}
filmstrip.addEventListener("scroll", updateFilmEdges, { passive: true });
const filmSize = new ResizeObserver(updateFilmEdges);
filmSize.observe(filmstrip);

// Keep the last thumbnail active while crossing the gap between rows.
filmstrip.onpointerleave = () => inspectPanel(-1);
let sorting;
mobileSort(filmstrip, mobile, reorder, () => {
  closeMenu();
  inspectPanel(-1);
});
filmstrip.onpointerdown = (e) => {
  if (mobile.matches) return;
  const button = e.target.closest("button[data-index]");
  if (
    !button ||
    e.button !== 0 ||
    !e.isPrimary ||
    sorting ||
    (e.pointerType === "touch" && !e.target.closest(".grip"))
  )
    return;
  sorting = {
    id: e.pointerId,
    from: +button.dataset.index,
    start: e.clientY,
    y: e.clientY,
  };
  button.setPointerCapture(e.pointerId);
};
// Use the original slot spacing for hit testing, independent of animated rows.
function trackDrop(final = false) {
  const s = sorting;
  const rect = filmstrip.getBoundingClientRect();
  const edge = Math.min(34, rect.height / 4);
  const speed = clamp(
    (s.y - clamp(s.y, rect.top + edge, rect.bottom - edge)) / 2,
    -14,
    14,
  );
  if (!final && speed) filmstrip.scrollTop += speed;
  const last = s.rows.length - 1;
  const dy = clamp(
    s.y - s.start + filmstrip.scrollTop - s.scroll,
    -s.from * s.pitch,
    (last - s.from) * s.pitch,
  );
  s.row.style.translate = `0 ${dy}px`;
  const target = clamp(s.from + Math.round(dy / s.pitch), 0, last);
  if (s.to !== target) {
    s.to = target;
    s.rows.forEach((row, i) => {
      if (i === s.from) return;
      const shift =
        i > s.from && i <= target ? -1 : i < s.from && i >= target ? 1 : 0;
      row.style.translate = `0 ${shift * s.pitch}px`;
    });
  }
  if (!final) s.frame = requestAnimationFrame(() => trackDrop());
}
filmstrip.onpointermove = (e) => {
  const s = sorting;
  if (!s || s.id !== e.pointerId) return;
  s.y = e.clientY;
  if (
    !s.frame &&
    Math.abs(s.y - s.start) > 5 &&
    filmstrip.childElementCount > 1
  ) {
    closeMenu();
    inspectPanel(-1);
    s.rows = [...filmstrip.children];
    s.row = s.rows[s.from];
    s.scroll = filmstrip.scrollTop;
    s.pitch =
      parseFloat(getComputedStyle(s.row).height) +
      parseFloat(getComputedStyle(filmstrip).rowGap);
    // Let the lift transition pick up the current press scale.
    for (const row of s.rows) {
      for (const animation of row.getAnimations()) {
        if (animation.transitionProperty !== "scale") animation.cancel();
      }
    }
    s.row.classList.add("lifted");
    filmstrip.classList.add("sorting");
    trackDrop();
  }
};
function endSort(e) {
  const s = sorting;
  if (!s || (e.pointerId != null && s.id !== e.pointerId)) return;
  const drop = e.type === "pointerup";
  if (s.frame && drop) {
    s.y = e.clientY;
    trackDrop(true);
  }
  sorting = null;
  if (!s.frame) return;
  cancelAnimationFrame(s.frame);
  // Centers stay stable as the lifted thumbnail changes size.
  const centerY = (row) => {
    const rect = row.getBoundingClientRect();
    return rect.top + rect.height / 2;
  };
  const centers = s.rows.map(centerY);
  const { scale, boxShadow } = getComputedStyle(s.row);
  // Rows are reused by index. Only the destination should animate back down.
  s.row.style.transition = "none";
  filmstrip.classList.remove("sorting");
  s.row.classList.remove("lifted");
  for (const row of s.rows) row.style.removeProperty("translate");
  if (drop) {
    const suppress = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    filmstrip.addEventListener("click", suppress, {
      once: true,
      capture: true,
    });
    setTimeout(() => filmstrip.removeEventListener("click", suppress, true), 0);
    centers.splice(s.to, 0, ...centers.splice(s.from, 1));
    reorder(s.from, s.to);
  }
  const shifts = s.rows.map((row, i) => centers[i] - centerY(row));
  s.row.style.removeProperty("transition");
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    s.rows.forEach((row, i) => {
      const landing = i === (drop ? s.to : s.from);
      if (!landing && Math.abs(shifts[i]) < 0.5) return;
      const zIndex = landing ? 2 : 0;
      row.animate(
        [
          {
            translate: `0 ${shifts[i]}px`,
            zIndex,
            ...(landing && { scale, boxShadow }),
          },
          { translate: "0 0", zIndex },
        ],
        landing
          ? { duration: 265, easing: "cubic-bezier(.22,.75,.28,1)" }
          : { duration: 185, easing: "cubic-bezier(.2,.8,.2,1)" },
      );
    });
  }
}
filmstrip.onpointercancel =
  filmstrip.onlostpointercapture =
  filmstrip.onpointerup =
    endSort;
window.addEventListener("blur", endSort);
window.addEventListener("resize", endSort);
const menu = $("slideMenu");
let menuTrigger, menuAnchorTop, menuAnchorLeft;
function closeMenu(restoreFocus = false) {
  if (!menuTrigger) return;
  menu.hidden = true;
  menuTrigger.setAttribute("aria-expanded", "false");
  if (restoreFocus) menuTrigger.focus({ preventScroll: true });
  menuTrigger = null;
}
function toggleMenu(trigger, index) {
  if (menuTrigger === trigger) return closeMenu(true);
  closeMenu();
  menuTrigger = trigger;
  trigger.setAttribute("aria-expanded", "true");
  $("editPanel").onclick = () => {
    if (index !== state.index) {
      choose(index);
      refresh();
    }
    setTool("select");
    if (mobile.matches) return;
    $("thumbs").children[index].firstElementChild.focus({
      preventScroll: true,
    });
  };
  const panel = state.panels[index];
  $("reset").hidden = panel.scale === 100 && panel.x === 0 && panel.y === 0;
  $("reset").onclick = () => {
    closeMenu(true);
    checkpoint();
    Object.assign(panel, { scale: 100, x: 0, y: 0 });
    refresh();
  };
  menu.hidden = false;
  const box = trigger.getBoundingClientRect();
  menuAnchorTop = box.top;
  menuAnchorLeft = box.left;
  const top =
    box.bottom + 3 + menu.offsetHeight <= innerHeight - 6
      ? box.bottom + 3
      : box.top - menu.offsetHeight - 3;
  menu.style.top = Math.max(6, top) + "px";
  menu.style.left = Math.max(6, box.right - menu.offsetWidth) + "px";
  $("single").onclick = async () => {
    closeMenu();
    await save(index);
    trigger.focus({ preventScroll: true });
  };
  $("single").focus({ preventScroll: true });
}
document.addEventListener(
  "pointerdown",
  (e) => {
    if (
      menuTrigger &&
      !menu.contains(e.target) &&
      !menuTrigger.contains(e.target)
    )
      closeMenu();
  },
  true,
);
document.addEventListener("focusin", (e) => {
  if (menuTrigger && !menu.contains(e.target) && e.target !== menuTrigger)
    closeMenu();
});
window.addEventListener("resize", () => closeMenu());
// A pending scroll event can arrive just after the menu opens.
document.addEventListener(
  "scroll",
  () => {
    if (
      menuTrigger &&
      (menuTrigger.getBoundingClientRect().top !== menuAnchorTop ||
        (mobile.matches &&
          menuTrigger.getBoundingClientRect().left !== menuAnchorLeft))
    )
      closeMenu();
  },
  true,
);

// Keep live previews on canvas so dragging never encodes a new image.
const thumbnailCache = new WeakMap();
// Keep each mode's thumbnail available when switching layouts.
const otherThumb = new WeakMap();
function warmThumbnails() {
  if (drag || sorting || editor.hidden || !state.panels.length) return;
  for (const [i, p] of state.panels.entries()) {
    const button = filmstrip.children[i]?.firstElementChild;
    if (!button) continue;
    if (!otherThumb.has(button))
      otherThumb.set(button, button.firstElementChild.cloneNode());
    drawThumbnail(otherThumb.get(button), p, true);
  }
  drawThumbnail($("avatar"), state.panels[0], true);
}
function drawThumbnail(canvas, p, asSlide = preview) {
  const key = JSON.stringify([p, asSlide, state.width, state.height, state.padding]);
  if (thumbnailCache.get(canvas) === key) return;
  const [l, t, r, b] = bounds(p.points);
  const ratio = asSlide
    ? state.width / state.height
    : ((r - l) * image.naturalWidth) / ((b - t) * image.naturalHeight);
  const size = canvas.id === "avatar" ? 144 : 480;
  const width = Math.max(2, Math.round(size * Math.min(1, ratio)));
  const height = Math.max(2, Math.round(size / Math.max(1, ratio)));
  render(
    canvas,
    overview || image,
    asSlide ? slidePanel(p) : panel(p.points),
    asSlide ? state : { width, height },
    width,
  );
  thumbnailCache.set(canvas, key);
}
let liveFrame;
function liveThumbnail() {
  if (liveFrame) return;
  liveFrame = requestAnimationFrame(() => {
    liveFrame = null;
    if (!preview && drag && current()) {
      const canvas = $("thumbs").children[state.index].querySelector("canvas");
      drawThumbnail(canvas, current());
    }
  });
}
function inspectPanel(i) {
  if (preview || drag || i === inspecting) return;
  stopPanelReveal();
  filmstrip.children[inspecting]?.firstElementChild.classList.remove("hover");
  filmstrip.children[i]?.firstElementChild.classList.add("hover");
  inspecting = i;
  actions();
  updateSpotlight();
}
// Fade the page once. Between thumbnails only the cutouts and their
// outlines crossfade, so unrelated artwork never brightens in the gaps.
function updateSpotlight() {
  const layer = svg.querySelector(".outlines");
  if (!layer) return;
  layer.classList.toggle("dim", inspecting >= 0);
  let spotlight = svg.querySelector(".spotlight");
  if (inspecting < 0) {
    spotlight?.classList.remove("shown");
    return;
  }
  if (!spotlight) {
    svg.insertAdjacentHTML(
      "beforeend",
      `<g class="spotlight" pointer-events="none">
        <mask id="spotlight-mask">
          <rect width="100%" height="100%" fill="white"/>
        </mask>
        <rect width="100%" height="100%" fill="white" fill-opacity=".85" mask="url(#spotlight-mask)"/>
      </g>`,
    );
    spotlight = svg.querySelector(".spotlight");
  }
  spotlight.classList.add("shown");
  if (!spotlight.querySelector(`[data-panel="${inspecting}"]`)) {
    const polygon = layer
      .querySelector(`[data-index="${inspecting}"] polygon`)
      .getAttribute("points");
    const shape = `<polygon data-panel="${inspecting}" points="${polygon}"`;
    spotlight
      .querySelector("mask")
      .insertAdjacentHTML("beforeend", `${shape} fill="black"/>`);
    spotlight.insertAdjacentHTML(
      "beforeend",
      `${shape} fill="none" stroke="${panelColor(inspecting)}" stroke-width="2"/>`,
    );
  }
  for (const shape of spotlight.querySelectorAll("[data-panel]"))
    shape.classList.toggle("shown", +shape.dataset.panel === inspecting);
}
function thumbnails() {
  filmstrip.style.setProperty("--slide-ratio", state.width / state.height);
  const list = $("thumbs"),
    scroll = list.scrollTop;
  while (list.childElementCount > state.panels.length)
    list.lastElementChild.remove();
  state.panels.forEach((p, i) => {
    let b = list.children[i]?.firstElementChild;
    if (!b) {
      b = document.createElement("button");
      b.innerHTML =
        '<canvas aria-hidden="true"></canvas><span></span><i class="grip" aria-hidden="true"></i>';
      const row = document.createElement("div");
      row.className = "thumbRow";
      row.append(b);
      list.append(row);
    }
    const row = b.parentElement;
    let more = row.querySelector(".more");
    if (preview && !more) {
      more = document.createElement("button");
      more.className = "more";
      more.setAttribute("aria-label", "Slide " + (i + 1) + " options");
      more.setAttribute("aria-haspopup", "menu");
      more.setAttribute("aria-controls", "slideMenu");
      more.setAttribute("aria-expanded", "false");
      more.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h.01M12 12h.01M19 12h.01" style="stroke-width:4"/></svg>';
      more.onclick = () => toggleMenu(more, i);
      row.append(more);
    } else if (!preview) more?.remove();
    b.classList.remove("hover");
    b.setAttribute("aria-pressed", selected(i));
    b.setAttribute("aria-label", (preview ? "Slide " : "Panel ") + (i + 1));
    b.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
    b.title = "Drag to reorder · Alt + ↑ / ↓";
    b.style.setProperty("--panel-color", panelColor(i));
    if (b.dataset.mode !== tool && (b.dataset.mode === "preview" || preview)) {
      const current = b.firstElementChild;
      const alternate = otherThumb.get(b);
      if (alternate) current.replaceWith(alternate);
      otherThumb.set(b, alternate ? current : current.cloneNode());
    }
    b.dataset.mode = tool;
    drawThumbnail(b.firstElementChild, p);
    if (preview && !i) drawThumbnail($("avatar"), p);
    const label = b.querySelector("span");
    label.textContent = i + 1;
    label.style.backgroundColor = panelColor(i);
    b.dataset.index = i;
    b.onpointerenter = (e) => {
      if (e.pointerType === "mouse" && !e.buttons) inspectPanel(i);
    };
    b.onclick = (e) => {
      if (preview && editor.dataset.sheet) {
        if (editor.dataset.sheet === "grid") sheet("slides");
        choose(i);
        refresh();
      } else select(i, e.shiftKey);
    };
    b.onkeydown = (e) => {
      if (!e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      const j = i + (e.key === "ArrowUp" ? -1 : 1);
      if (state.panels[j]) {
        reorder(i, j);
        list.children[j].firstElementChild.focus({ preventScroll: true });
      }
    };
  });
  // Rows resize together when the slide aspect ratio changes.
  if (list.firstElementChild) filmSize.observe(list.firstElementChild);
  list.scrollTop = scroll;
  list.children[state.index]?.scrollIntoView({
    block: "nearest",
    inline: "nearest",
  });
  updateFilmEdges();
}
function refresh() {
  home?.changed();
  $("zoomReadout").hidden = true;
  closeMenu();
  if (preview && !current()) setTool("select", false);
  const count = state.panels.length;
  for (const id of ["width", "height", "format"]) $(id).value = state[id];
  syncPadding();
  $("custom").hidden = state.format !== "Custom";
  $("undo").disabled = !undo.length;
  $("redo").disabled = !redo.length;

  $("slidesTab").querySelector("span").textContent = preview
    ? "Slides " + count
    : "Panels";
  $("sectionTitle").textContent = preview ? "Preview" : "Panels";
  $("next").disabled = !count;
  $("save").querySelector("span").textContent =
    count === 1 ? "Export slide" : "Export " + count + " slides";
  $("save").title = $("save").textContent;
  for (const id of ["style", "save", "panels"]) $(id).hidden = !preview;
  for (const id of ["next", "open"]) $(id).hidden = preview;
  $("drawing").hidden = preview;
  $("hint").textContent = hints[tool];
  for (const b of document.querySelectorAll("[data-tool]")) {
    b.setAttribute("aria-pressed", tool === b.dataset.tool);
  }
  svg.classList.toggle("drawing", ["draw", "polygon"].includes(tool));
  editor.dataset.tool = tool;
  hover = inspecting = -1;
  thumbnails();
  carousel.update(preview, state.index, count);
  resize();
}
function resize(viewportOnly = false) {
  if (editor.hidden) return;
  const ratio = preview
    ? state.width / state.height
    : image.naturalWidth / image.naturalHeight;
  if (preview) {
    // Fit the whole simulated post, including its header and action row, on short screens.
    const compact = view.clientWidth < 440 || view.clientHeight * ratio < 520;
    $("post").classList.toggle("compact", compact);
    const scale = clamp(view.clientHeight / (210 / ratio + 172), 0.1, 1);
    view.style.setProperty("--post-scale", scale);
  }
  const styles = getComputedStyle(view);
  const padding = 2 * parseFloat(styles.paddingLeft);
  const vertical =
    parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
  const w =
    Math.max(
      1,
      Math.min(
        view.clientWidth - padding,
        (view.clientHeight - vertical) * ratio,
      ),
    ) * navigation.zoom;
  page.style.width = w + "px";
  page.style.height = w / ratio + "px";
  navigation.position(w, w / ratio, mobile.matches && !preview);
  $("slides").hidden = !preview;
  svg.style.display = preview ? "none" : "";
  image.hidden = preview;
  if (!preview || !viewportOnly) paint();
}
const navigation = canvasNavigation(view, page, {
  resize: () => resize(true),
  actions,
  enabled: () => !preview && !editor.hidden,
  selection: () =>
    hasSelection && current()
      ? bounds(
          second === null
            ? current().points
            : current().points.concat(state.panels[second].points),
        )
      : null,
  busy: () => !!drag || editor.inert || editor.hidden,
  cancelEdit: () => {
    pendingTouch = null;
    if (drag) page.onpointercancel();
  },
});
new ResizeObserver(() => resize(true)).observe(view, { box: "border-box" });
function actions() {
  context.hidden =
    editor.hidden ||
    !current() ||
    inspecting >= 0 ||
    (!mobile.matches && !!editor.dataset.sheet) ||
    preview ||
    tool !== "select" ||
    !hasSelection ||
    (!!drag && !mobile.matches);
  if (context.hidden) return;
  $("merge").hidden = second === null;
  $("remove").hidden = second !== null;
  if (mobile.matches) return;
  const [l, t, r, b] = bounds(
    second === null
      ? current().points
      : current().points.concat(state.panels[second].points),
  );
  // Anchor to the visible selection, even when adjacent panels fill the page.
  const box = page.getBoundingClientRect();
  const stage = $("stage").getBoundingClientRect();
  const left = Math.max(0, box.left - stage.left + l * box.width);
  const right = Math.min(stage.width, box.left - stage.left + r * box.width);
  const top = Math.max(0, box.top - stage.top + t * box.height);
  const bottom = Math.min(
    view.clientHeight,
    box.top - stage.top + b * box.height,
  );
  if (right <= left || bottom <= top) {
    context.hidden = true;
    return;
  }
  const width = context.offsetWidth,
    height = context.offsetHeight;
  if (second === null) {
    // Prefer the space above the corner, then the right edge. Avoid
    // covering neighboring panels when either spot is clear.
    const gap = 12;
    const above = [
      clamp(right - width, 4, stage.width - width - 4),
      top - height - gap,
    ];
    const beside = [right + gap, clamp(top, 4, view.clientHeight - height - 4)];
    const clear = ([x, y]) =>
      !state.panels.some((other, i) => {
        if (i === state.index) return false;
        const [l, t, r, b] = bounds(other.points);
        const ox = box.left - stage.left,
          oy = box.top - stage.top;
        return (
          ox + l * box.width < x + width &&
          ox + r * box.width > x &&
          oy + t * box.height < y + height &&
          oy + b * box.height > y
        );
      });
    let position;
    if (above[1] >= 4) position = above;
    if (
      (!position || !clear(above)) &&
      beside[0] + width <= stage.width - 4 &&
      clear(beside)
    )
      position = beside;
    if (!position) {
      // Keep Delete reachable beside the tools if zoom or a short viewport
      // leaves no space at the corner.
      const tools = $("canvasTools").getBoundingClientRect();
      position = [
        Math.min(stage.width - width - 4, tools.right - stage.left + 10),
        tools.top - stage.top + (tools.height - height) / 2,
      ];
    }
    const [x, y] = position;
    context.style.left = x + "px";
    context.style.top = y + "px";
    return;
  }
  const fits = right - left >= width + 60 && bottom - top >= height + 42;
  const px = clamp(
    fits ? right - width - 16 : (left + right - width) / 2,
    4,
    stage.width - width - 4,
  );
  const py = fits
    ? top + 16
    : top >= height + 16
      ? top - height - 12
      : Math.min(bottom + 12, view.clientHeight - height - 4);
  context.style.left = px + "px";
  context.style.top = py + "px";
}
// Pointer and pinch input can arrive several times between display frames.
// Always paint the latest state, and flush immediately for discrete actions.
let paintFrame;
function requestPaint() {
  if (!paintFrame) paintFrame = requestAnimationFrame(paint);
}
function paint() {
  cancelAnimationFrame(paintFrame);
  paintFrame = null;
  stopPanelReveal();
  $("pathTools").hidden = tool !== "polygon" || !points.length;
  $("finish").disabled = points.length < 3;
  actions();
  if (preview) {
    $("centerGuides").classList.toggle(
      "vertical",
      guides.some(([k]) => k === 0),
    );
    $("centerGuides").classList.toggle(
      "horizontal",
      guides.some(([k]) => k === 1),
    );
    carousel.paint();
    return;
  }
  const W = page.clientWidth,
    H = page.clientHeight,
    pixel = ([x, y]) => [x * W, y * H];
  const polys = state.panels.map((p) => p.points.map(pixel));
  let html = "";
  const focused = tool === "select" && hasSelection;
  if (focused && polys.length > 1) {
    // Leave the entire selection clear even where panel outlines overlap.
    const mask = (active) =>
      polys
        .map((v, i) =>
          selected(i) === active
            ? `<polygon points="${v.join(" ")}" fill="${active ? "black" : "white"}"/>`
            : "",
        )
        .join("");
    html += `<defs><mask id="fade">${mask(false)}${mask(true)}</mask></defs>
    <rect width="100%" height="100%" fill="white" opacity=".36" mask="url(#fade)" pointer-events="none"/>`;
  }
  // Paint selected polygons last so the visible selection wins hit testing.
  const order = polys.map((_, i) => i);
  if (focused) order.sort((a, b) => Number(selected(a)) - Number(selected(b)));
  order.forEach((i) => {
    const v = polys[i];
    const active = focused && selected(i);
    const [x, y] = v.reduce((a, b) => (a[0] + a[1] < b[0] + b[1] ? a : b));
    html += `<g data-index="${i}" color="${panelColor(i)}" opacity="${focused && !active ? 0.45 : 1}">
      <polygon points="${v.join(" ")}" fill="currentColor" fill-opacity="${active ? 0.065 : 0}" stroke="currentColor" stroke-linejoin="round" stroke-opacity="${active ? 1 : 0.65}" stroke-width="${active ? 2 : 1}"/>
      <circle cx="${x + 16}" cy="${y + 16}" r="10" fill="currentColor"/>
      <text x="${x + 16}" y="${y + 20}" text-anchor="middle" fill="white">${i + 1}</text></g>`;
  });
  function line(a, b, attr = "", stroke = "transparent", width = 14) {
    return (
      "<line " +
      attr +
      ' x1="' +
      a[0] +
      '" y1="' +
      a[1] +
      '" x2="' +
      b[0] +
      '" y2="' +
      b[1] +
      '" stroke="' +
      stroke +
      '" stroke-width="' +
      width +
      '"/>'
    );
  }
  function dot([x, y], attrs, r = 5) {
    return (
      "<g " +
      attrs +
      '><circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="' +
      r +
      '" fill="white" stroke="#181818" stroke-width="1.7"/><circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="11" fill="transparent"/></g>'
    );
  }
  if (current() && focused && second === null) {
    html += '<g class="handles" color="' + panelColor(state.index) + '">';
    const v = polys[state.index];
    // Local Y is perpendicular to the edge. Winding determines the inward side.
    const area = v.reduce((sum, [x, y], i) => {
      const [a, b] = v[(i + 1) % v.length];
      return sum + x * b - a * y;
    }, 0);
    const offset = area > 0 ? 23 : -23;
    v.forEach(([x, y], i) => {
      const [a, b] = v[(i + 1) % v.length],
        length = Math.hypot(a - x, b - y);
      html += '<g data-edge="' + i + '">' + line([x, y], [a, b]);
      if (length > 24) {
        const angle = (Math.atan2(b - y, a - x) * 180) / Math.PI;
        html +=
          '<g transform="translate(' +
          (a + x) / 2 +
          " " +
          (b + y) / 2 +
          ") rotate(" +
          angle +
          ')">';
        // Bridge the hover gap without stealing panel drags when the button is hidden.
        html +=
          '<rect x="-8" y="-3" width="16" height="6" rx="3" fill="white" stroke="black"/><g class="insert-position" data-offset="' +
          offset +
          '">';
        html += line([0, 0], [0, offset], 'class="bridge"', "transparent", 22);
        html +=
          '<g data-insert="' +
          i +
          '" transform="translate(0 ' +
          offset +
          ") rotate(" +
          -angle +
          ')">' +
          '<title>Add point</title><circle r="13" fill="transparent"/>' +
          '<g class="insert-icon"><circle r="9" fill="white" stroke="#181818" stroke-width="1.5"/>' +
          '<path d="M-4 0H4M0 -4V4" stroke="#181818" stroke-width="2" stroke-linecap="round"/></g></g></g></g>';
      }
      html += "</g>";
    });
    v.forEach((p, i) => {
      html += dot(
        p,
        `data-point="${i}" class="${selectedPoint === i ? "picked" : ""}"`,
      );
    });
    html += "</g>";
  }
  if (points.length) {
    const v = points.map(pixel);
    const shape = tool === "draw" ? "polygon" : "polyline";
    const attrs = `points="${v.join(" ")}" fill="none"`;
    html += `<${shape} ${attrs} stroke="#111" stroke-width="3"/>
      <${shape} ${attrs} stroke="white" stroke-dasharray="5 4"/>`;
    const canClose = tool === "polygon" && v.length >= 3;
    for (const [i, p] of v.entries()) {
      html += dot(p, canClose && i === 0 ? 'class="close-outline"' : "");
    }
  }
  paintOutlines(svg, html, focused && second === null ? current() : null);
  if (inspecting >= 0) updateSpotlight();
}
function coords(e) {
  const b = page.getBoundingClientRect();
  return [
    clamp((e.clientX - b.left) / b.width),
    clamp((e.clientY - b.top) / b.height),
  ];
}
function snap(n, k, e, { skip = [], anchor, sign = 1 } = {}) {
  if (e.altKey || !sourceFeatures) return n;
  const { gaps, edges } = sourceFeatures[k],
    targets = [...edges, ...gaps];
  for (const poly of state.outlines) targets.push(...poly.map((p) => p[k]));
  for (const [i, p] of state.panels.entries()) {
    if (skip.includes(i)) continue;
    const box = bounds(p.points);
    targets.push(...p.points.map((v) => v[k]));
    if (anchor != null) targets.push(anchor + sign * (box[k + 2] - box[k]));
  }
  let distance = 6 / (k ? page.clientHeight : page.clientWidth),
    best;
  for (const value of targets)
    if (value >= 0 && value <= 1 && Math.abs(n - value) < distance) {
      distance = Math.abs(n - value);
      best = value;
    }
  return best ?? n;
}
function moveBox(box, dx, dy, e, skip) {
  const delta = [dx, dy].map((d, k) => {
    const first = snap(box[k] + d, k, e, { skip });
    if (first !== box[k] + d) return first - box[k];
    return snap(box[k + 2] + d, k, e, { skip }) - box[k + 2];
  });
  return delta.map((d, k) => clamp(d, -box[k], 1 - box[k + 2]));
}
function loupe(e, [x, y]) {
  if (e.pointerType !== "touch") return;
  const lens = $("loupe"),
    ctx = lens.getContext("2d");
  const w = image.naturalWidth,
    h = image.naturalHeight,
    size = (48 * w) / page.clientWidth;
  lens.hidden = false;
  lens.style.left = clamp(e.clientX - 54, 5, innerWidth - 113) + "px";
  lens.style.top = (e.clientY > 150 ? e.clientY - 142 : e.clientY + 34) + "px";
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 216, 216);
  ctx.drawImage(
    image,
    x * w - size / 2,
    y * h - size / 2,
    size,
    size,
    0,
    0,
    216,
    216,
  );
  ctx.beginPath();
  ctx.moveTo(80, 108);
  ctx.lineTo(136, 108);
  ctx.moveTo(108, 80);
  ctx.lineTo(108, 136);
  ctx.strokeStyle = "white";
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = "black";
  ctx.lineWidth = 2;
  ctx.stroke();
}
function add(p) {
  if (!valid(p)) {
    notice("Draw a larger outline without crossing edges.");
    return;
  }
  checkpoint();
  choose(state.panels.push(panel(p)) - 1);
  setTool("select");
}
$("finish").onclick = () => add(points);
$("backPoint").onclick = () => {
  points.pop();
  paint();
};
$("merge").onclick = () => {
  if (second === null) return;
  const first = Math.min(state.index, second),
    last = Math.max(state.index, second);
  const outline = mergeOutline(current().points, state.panels[second].points);
  if (!valid(outline)) return notice("Adjust the panel edges before merging.");
  checkpoint();
  state.panels[first] = panel(outline);
  state.panels.splice(last, 1);
  choose(first);
  refresh();
};
function deletePoint() {
  const v = current().points.filter((_, i) => i !== selectedPoint);
  if (!valid(v))
    return notice("Keep at least three points and avoid crossing edges.");
  checkpoint();
  current().points = isBox(v) ? rect(...bounds(v)) : v;
  selectedPoint = null;
  lastTap = null;
  refresh();
}
function deletePanel() {
  if (!current() || !hasSelection || second !== null) return;
  checkpoint();
  removeWithMotion(filmstrip, svg, state.index, () => {
    if (mobile.matches) {
      navigation.reset();
      hasSelection = false;
    }
    state.panels.splice(state.index, 1);
    state.index = clamp(state.index, 0, Math.max(0, state.panels.length - 1));
    setTool("select");
  });
}
$("remove").onclick = deletePanel;
let lastTap, pendingTouch, holdEdge, backgroundTap;
view.addEventListener(
  "pointerdown",
  (e) => {
    if (preview || (!mobile.matches && e.pointerType !== "touch")) return;
    navigation.stop();
    if (
      !e.isPrimary ||
      tool !== "select" ||
      e.target.closest("[data-index],[data-edge],[data-point]")
    ) {
      backgroundTap = null;
      return;
    }
    if (
      backgroundTap &&
      e.timeStamp - backgroundTap.timeStamp < 340 &&
      Math.hypot(
        e.clientX - backgroundTap.clientX,
        e.clientY - backgroundTap.clientY,
      ) < 30
    ) {
      clearSelection();
      navigation.fit();
      backgroundTap = null;
    } else backgroundTap = e;
  },
  true,
);
page.addEventListener("contextmenu", (e) => {
  if (mobile.matches || e.pointerType === "touch") e.preventDefault();
});
page.onpointerdown = (e) => {
  if (e.button !== 0 || drag || !e.isPrimary) return;
  e.preventDefault();
  page.focus({ preventScroll: true });
  page.setPointerCapture(e.pointerId);
  // A second finger can turn a tap into a pinch, including on + and polygon vertices.
  if (e.pointerType === "touch") {
    pendingTouch = e;
    if (tool === "select" && e.target.closest("[data-edge]")) {
      clearTimeout(holdEdge);
      holdEdge = setTimeout(() => {
        if (pendingTouch !== e) return;
        pendingTouch = null;
        beginEdit(e, true);
      }, 360);
    }
  } else beginEdit(e);
};
function beginEdit(e, held = false) {
  cancelDetection();
  guides = [];
  const a = coords(e),
    target =
      e.target.closest("[data-index],[data-point],[data-edge],[data-insert]")
        ?.dataset || {};
  if (tool === "polygon") {
    if (
      points.length >= 3 &&
      Math.hypot(
        (a[0] - points[0][0]) * page.clientWidth,
        (a[1] - points[0][1]) * page.clientHeight,
      ) < 14
    )
      $("finish").click();
    else {
      points.push(a.map((n, k) => snap(n, k, e)));
      paint();
    }
    return;
  }
  let { index, edge, point, insert } = target;
  if (tool === "select") {
    selectedPoint = point == null ? null : +point;
    if (
      edge != null &&
      e.pointerType !== "touch" &&
      e.target.closest("[data-edge]").querySelector(".insert-position.inline")
    )
      insert = edge;
    if (held) insert = edge;
    if (insert != null) {
      const v = current().points,
        i = +insert,
        next = v[(i + 1) % v.length];
      const edgeGroup = e.target.closest("[data-edge]");
      let fraction = Number(edgeGroup.dataset.fraction ?? 0.5);
      if (held) {
        const line = edgeGroup.firstElementChild;
        const start = line.getPointAtLength(0),
          end = line.getPointAtLength(line.getTotalLength());
        const dx = end.x - start.x,
          dy = end.y - start.y;
        fraction = clamp(
          ((a[0] * page.clientWidth - start.x) * dx +
            (a[1] * page.clientHeight - start.y) * dy) /
            (dx * dx + dy * dy),
          0.04,
          0.96,
        );
      }
      // Keep the original outline for cancel and a single undo on release.
      selectedPoint = i + 1;
      lastTap = null;
      drag = {
        id: e.pointerId,
        a,
        point: selectedPoint,
        inserting: true,
        before: structuredClone(state),
      };
      v.splice(
        i + 1,
        0,
        v[i].map((n, k) => n + (next[k] - n) * fraction),
      );
      if (held) loupe(e, a);
      paint();
      return;
    }
    if (index != null) {
      if (e.shiftKey && hasSelection) {
        select(+index, true);
        return;
      }
      choose(+index);
    } else if (point == null && edge == null) {
      clearSelection();
      return;
    }
  }
  drag = {
    id: e.pointerId,
    a: tool === "draw" ? a.map((n, k) => snap(n, k, e)) : a,
    point,
    edge,
    before: structuredClone(state),
  };
  if (point != null) loupe(e, a);
  paint();
}
function startPendingTouch(e) {
  if (pendingTouch?.pointerId !== e.pointerId) return;
  const start = pendingTouch;
  pendingTouch = null;
  beginEdit(start);
}
page.onpointermove = (e) => {
  if (
    pendingTouch &&
    Math.hypot(
      e.clientX - pendingTouch.clientX,
      e.clientY - pendingTouch.clientY,
    ) > 4
  )
    startPendingTouch(e);
  if (!drag) {
    if (tool === "select" && e.pointerType !== "touch") {
      const edge = e.target.closest("[data-edge]");
      const marker = edge?.querySelector(".insert-position");
      if (marker) {
        const axis = marker.parentNode;
        const cursor = new DOMPoint(e.clientX, e.clientY).matrixTransform(
          axis.getScreenCTM().inverse(),
        );
        // Leave a stable path to the offset button while crossing the gap.
        if (Math.abs(cursor.y) > 7 && !marker.classList.contains("inline"))
          return;
        const length = edge.firstElementChild.getTotalLength();
        const shift = clamp(cursor.x, 12 - length / 2, length / 2 - 12);
        const onHandle = Math.abs(shift) <= 10;
        const along = onHandle ? 0 : shift;
        marker.classList.toggle("inline", !onHandle);
        marker.setAttribute(
          "transform",
          `translate(${along} ${onHandle ? 0 : -Number(marker.dataset.offset)})`,
        );
        edge.dataset.fraction = 0.5 + along / length;
      }
      const i = e.target.closest("[data-index]")?.dataset.index;
      if (hover !== Number(i ?? -1)) highlight(Number(i ?? -1));
    }
    return;
  }
  if (drag.id !== e.pointerId) return;
  const { a, point, edge, before } = drag,
    b = coords(e),
    p = before.panels[before.index];
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  if (
    !drag.moved &&
    Math.hypot(dx * page.clientWidth, dy * page.clientHeight) < 3
  )
    return;
  drag.moved = true;
  guides = [];
  if (tool === "draw") {
    const end = b.map((n, k) =>
      snap(n, k, e, { anchor: a[k], sign: Math.sign(n - a[k]) }),
    );
    points = rect(...bounds([a, end]));
    if (e.shiftKey) {
      const ratio = page.clientWidth / page.clientHeight;
      const side = Math.min(
        Math.max(Math.abs(dx), Math.abs(dy) / ratio),
        dx < 0 ? a[0] : 1 - a[0],
        (dy < 0 ? a[1] : 1 - a[1]) / ratio,
      );
      points = rect(
        ...bounds([
          a,
          [
            a[0] + (dx < 0 ? -side : side),
            a[1] + (dy < 0 ? -side : side) * ratio,
          ],
        ]),
      );
    }
    loupe(e, end);
  } else if (preview) {
    const [x, y] = snapSlide(
      p.x + dx,
      p.y + dy,
      page.clientWidth,
      page.clientHeight,
      e.altKey,
    );
    current().x = x;
    current().y = y;
    if (!e.altKey) {
      if (x === 0) guides.push([0, 0.5]);
      if (y === 0) guides.push([1, 0.5]);
    }
  } else if (point != null || edge != null) {
    const skip = [state.index];
    if (!drag.inserting && isBox(p.points)) {
      const box = bounds(p.points);
      const handle =
        point != null
          ? rect(0, 0, 1, 1)[point]
          : [
              [null, 0],
              [1, null],
              [null, 1],
              [0, null],
            ][edge];
      const pos = handle.map((side, k) =>
        side == null
          ? 0
          : snap(box[k + 2 * side] + (k ? dy : dx), k, e, {
              skip,
              anchor: box[k + 2 * (1 - side)],
              sign: side ? 1 : -1,
            }),
      );
      const next = resizeBox(box, handle, pos, e);
      if (valid(rect(...next))) {
        current().points = rect(...next);
      }
      if (point != null) loupe(e, rect(...next)[point]);
    } else {
      const v = structuredClone(drag.inserting ? current().points : p.points);
      if (point != null) {
        // The + can be offset from the line. Follow the pointer once it moves.
        const position = drag.inserting
          ? b
          : [v[point][0] + dx, v[point][1] + dy];
        v[point] = position.map((n, k) => clamp(snap(n, k, e, { skip })));
        loupe(e, v[point]);
      } else {
        const indices = [+edge, (+edge + 1) % v.length];
        const d = moveBox(bounds(indices.map((i) => v[i])), dx, dy, e, skip);
        for (const i of indices) v[i] = v[i].map((n, k) => n + d[k]);
      }
      if (valid(v)) current().points = v;
    }
  } else {
    const original = before.panels[before.index];
    const box = bounds(original.points);
    const delta = moveBox(box, dx, dy, e, [before.index]);
    current().points = original.points.map((v) =>
      v.map((n, k) => n + delta[k]),
    );
  }
  if (!preview && tool === "select") liveThumbnail();
  requestPaint();
};
page.onpointerleave = () => highlight(-1);
page.onpointercancel = () => {
  pendingTouch = null;
  if (!drag) return;
  if (drag.inserting) selectedPoint = null;
  state = drag.before;
  drag = null;
  guides = [];
  points = [];
  $("loupe").hidden = true;
  refresh();
};
page.onpointerup = (e) => {
  startPendingTouch(e);
  if (!drag || drag.id !== e.pointerId) return;
  const { before, moved, point, edge, inserting } = drag;
  drag = null;
  guides = [];
  $("loupe").hidden = true;
  if (tool === "draw") {
    if (moved) add(points);
  } else if (moved || inserting) checkpoint(before);
  else if (point != null) {
    const key = state.index + "-" + point;
    if (
      !isBox(current().points) &&
      lastTap?.key === key &&
      performance.now() - lastTap.time < 380
    ) {
      const v = structuredClone(current().points);
      v.splice(+point, 1);
      if (valid(v)) {
        checkpoint();
        selectedPoint = null;
        current().points = isBox(v) ? rect(...bounds(v)) : v;
      }
      lastTap = null;
    } else lastTap = { key, time: performance.now() };
  } else lastTap = null;
  points = [];
  refresh();
  if (
    mobile.matches &&
    tool === "select" &&
    !moved &&
    !inserting &&
    point == null &&
    edge == null &&
    hasSelection &&
    current() &&
    second === null &&
    editor.dataset.sheet === "grid"
  ) {
    sheet("slides", false);
    resize(true);
  }
};
window.onkeyup = (e) => {
  if (e.key.toLowerCase() === "h") editor.classList.remove("clean");
};
window.onblur = () => editor.classList.remove("clean");
function updateFrame(refreshFrame) {
  changeFormat(
    page,
    filmstrip,
    overview,
    preview && current() ? () => slidePanel(current()) : null,
    refreshFrame,
  );
}
function syncPadding() {
  const value = state.padding + "%";
  $("padding").value = state.padding;
  $("padding").style.setProperty("--fill", (100 * state.padding) / $("padding").max + "%");
  $("padding").setAttribute("aria-valuetext", value);
  $("paddingValue").value = value;
  $("resetPadding").disabled = state.padding === defaultPadding;
}
let adjustingPadding = false;
$("padding").oninput = (e) => {
  if (!adjustingPadding) {
    checkpoint();
    adjustingPadding = true;
    $("undo").disabled = false;
    $("redo").disabled = true;
  }
  state.padding = e.target.valueAsNumber;
  syncPadding();
  requestPaint();
  home?.changed();
};
function finishPadding() {
  if (!adjustingPadding) return;
  adjustingPadding = false;
  refresh();
}
$("padding").onchange = finishPadding;
$("padding").onblur = finishPadding;
$("padding").onpointercancel = finishPadding;
$("resetPadding").onclick = () => {
  checkpoint();
  state.padding = defaultPadding;
  refresh();
};
function updateFormat(change) {
  checkpoint();
  updateFrame(() => {
    change();
    refresh();
  });
}
$("format").onchange = (e) =>
  updateFormat(() => {
    state.format = e.target.value;
    if (state.format !== "Custom") {
      const [w, h] = state.format.split(":").map(Number);
      state.width = 2160;
      state.height = (2160 * h) / w;
    }
  });
for (const id of ["width", "height"])
  $(id).onchange = (e) =>
    updateFormat(() => {
      state[id] = clamp(Math.round(+e.target.value), 64, 4096);
    });
window.onkeydown = (e) => {
  if (sorting?.frame) {
    if (e.key === "Escape") endSort(e);
    return;
  }
  if (menuTrigger) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = [...menu.querySelectorAll("button:not([hidden])")];
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next =
        (items.indexOf(document.activeElement) + step + items.length) %
        items.length;
      items[next].focus({ preventScroll: true });
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeMenu(true);
    } else if (e.key === "Tab") closeMenu(true);
    return;
  }
  if (editor.hidden || editor.inert || e.target.matches("input,select") || drag)
    return;
  const k = e.key.toLowerCase();
  if (k === "h" && !preview && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    editor.classList.add("clean");
    return;
  }
  if ((e.metaKey || e.ctrlKey) && k === "z") {
    e.preventDefault();
    $(e.shiftKey ? "redo" : "undo").click();
  } else if (e.metaKey || e.ctrlKey || e.altKey) return;
  else if (k === "escape") {
    sheet(null);
    setTool("select");
  } else if (k === "enter" && tool === "polygon") {
    e.preventDefault();
    $("finish").click();
  } else if (k === "delete" || k === "backspace") {
    e.preventDefault();
    if (tool === "polygon") {
      points.pop();
      paint();
    } else if (!preview && tool === "select" && hasSelection && !e.repeat) {
      if (selectedPoint !== null) deletePoint();
      else deletePanel();
    }
  } else if (preview && (k === "arrowleft" || k === "arrowright"))
    carousel.go(state.index + (k === "arrowleft" ? -1 : 1));
  else if (current() && (k === "arrowleft" || k === "arrowright"))
    select(
      clamp(
        hasSelection ? state.index + (k === "arrowleft" ? -1 : 1) : 0,
        0,
        state.panels.length - 1,
      ),
    );
  else if (!e.repeat && ["r", "s", "p", "v"].includes(k))
    setTool(
      {
        r: "draw",
        s: "select",
        p: "polygon",
        v: !preview && current() ? "preview" : "select",
      }[k],
    );
};
function filename(i) {
  return String(i + 1).padStart(2, "0") + "-" + sourceName + ".png";
}
async function save(index = null) {
  if (!current() || editor.inert || loading) return;
  editor.inert = true;
  const all = index === null && state.panels.length > 1;
  const target = index ?? state.index;
  const total = all ? state.panels.length : 1;
  const status = mobile.matches ? exportStatus(total) : null;
  let outcome = "error";
  const canvas = document.createElement("canvas");
  async function blob(i) {
    status?.start(
      filmstrip.children[i].querySelector("canvas"),
      all ? i + 1 : 1,
    );
    if (!status)
      notice("Saving slide " + (i + 1) + " of " + state.panels.length + "…", 0);
    await renderExport(canvas, image, slidePanel(state.panels[i]), state);
    const png = await new Promise((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(Error("Encoding failed"))),
        "image/png",
      ),
    );
    status?.encoded(all ? i + 1 : 1);
    return png;
  }
  async function* files() {
    const start = all ? 0 : target;
    const end = all ? state.panels.length : target + 1;
    for (let i = start; i < end; i++) {
      const data = await blob(i);
      yield new File([data], filename(i), { type: data.type });
    }
  }
  try {
    const useSheet =
      navigator.share &&
      navigator.canShare &&
      (matchMedia("(pointer: coarse)").matches ||
        (mobile.matches && navigator.maxTouchPoints > 0));
    let data;
    if (useSheet) {
      const slides = [];
      for await (const file of files()) slides.push(file);
      canvas.width = canvas.height = 0;
      notice("");
      const result = await shareSlides(slides);
      if (result !== "unsupported") {
        outcome = result;
        return;
      }
      // Reuse the encoded files if this browser rejects the type or batch size.
      data = all ? await downloadZip(slides).blob() : slides[0];
    } else {
      data = all ? await downloadZip(files()).blob() : await blob(target);
    }
    const a = document.createElement("a");
    a.download = all ? sourceName + ".zip" : filename(target);
    a.href = URL.createObjectURL(data);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    outcome = useSheet ? "fallback" : "download";
    if (!status)
      notice(
        useSheet
          ? all
            ? "Sharing unavailable. Downloading a ZIP instead."
            : "Sharing unavailable. Downloading the image instead."
          : "",
      );
  } catch (err) {
    console.error(err);
    if (!status) notice("Export failed. Try a smaller output size.");
  } finally {
    canvas.width = canvas.height = 0;
    editor.inert = false;
    status?.finish(outcome);
  }
}
$("save").onclick = () => save();

const tip = installTip(() =>
  loading || editor.inert || drag || sorting || menuTrigger || points.length ||
  document.activeElement.matches("input")
);

if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("./sw.js").catch((error) => {
    console.warn("Offline setup unavailable", error);
  });
}
