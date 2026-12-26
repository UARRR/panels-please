const drawings = [...document.querySelectorAll(".guide li svg")];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const visible = new Set();
let active, restart;

// Skip offscreen steps so the reader never waits for a gesture they can't see.
function updatePlayback() {
  const enabled = !document.hidden && !reduced.matches;
  if (enabled && active && visible.has(active)) return;

  clearTimeout(restart);
  active?.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
  active?.classList.remove("playing");
  active = undefined;
  if (enabled && visible.size) playNext(-1);
}

// Drive the pen, outline and anchor pops from the same polygon vertices.
const outline = guidePolygon();
function guidePolygon() {
  const polygon = document.querySelector(".guide .trace");
  const svg = polygon.ownerSVGElement;
  const points = Array.from(polygon.points);
  const anchors = points.map(({ x, y }) => {
    const dot = document.createElementNS(svg.namespaceURI, "circle");
    dot.setAttribute("cx", x);
    dot.setAttribute("cy", y);
    dot.setAttribute("r", 4);
    dot.style.transformOrigin = `${x}px ${y}px`;
    svg.querySelector(".anchors").append(dot);
    return dot;
  });

  function trace() {
    const length = polygon.getTotalLength();
    const pen = [], line = [];
    let distance = 0;
    const duration = 3100;
    for (const [i, point] of [...points, points[0]].entries()) {
      if (i) distance += Math.hypot(point.x - points[i-1].x, point.y - points[i-1].y);
      const offset = i / points.length;
      const easing = "cubic-bezier(.36,0,.26,1)";
      pen.push({
        offset, easing,
        transform: `translate(${point.x - points[0].x}px, ${point.y - points[0].y}px)`,
      });
      line.push({ offset, easing, strokeDashoffset: String(length - distance) });
      anchors[i % points.length].animate(
        { scale: [i === points.length ? 1 : 0, 1.4, .9, 1] },
        { duration: 330, delay: duration * offset, fill: i === points.length ? "none" : "backwards" },
      );
    }
    polygon.style.strokeDasharray = String(length);
    polygon.animate(line, duration);
    svg.querySelector(".pen").animate(pen, duration);
  }
  return { svg, trace };
}

async function playNext(previous) {
  const index = drawings.findIndex((svg, i) => i > previous && visible.has(svg));
  if (index < 0) {
    restart = setTimeout(() => playNext(-1), 550);
    return;
  }

  const svg = drawings[index];
  active = svg;
  svg.classList.add("playing");
  if (svg === outline.svg) outline.trace();
  const animations = svg.getAnimations({ subtree: true });
  if (!animations.length) {
    svg.classList.remove("playing");
    active = undefined;
    return;
  }
  try {
    await Promise.all(animations.map((animation) => animation.finished));
  } catch {
    // Scrolling away or turning on reduced motion cancels the current pass.
    return;
  }
  svg.classList.remove("playing");
  active = undefined;
  playNext(index);
}

const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.intersectionRatio >= 0.45) visible.add(entry.target);
    else visible.delete(entry.target);
  }
  updatePlayback();
}, { threshold: 0.45 });

drawings.forEach(svg => observer.observe(svg));
document.addEventListener("visibilitychange", updatePlayback);
reduced.addEventListener("change", updatePlayback);
