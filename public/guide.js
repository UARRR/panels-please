const demo = document.querySelector(".walkthrough video");
const playDemo = document.querySelector(".walkthrough button");
demo.controls = false;
playDemo.hidden = false;
playDemo.addEventListener("click", () => {
  playDemo.hidden = true;
  demo.controls = true;
  demo.focus({ preventScroll: true });
  demo.play().catch(() => {
    // Keep native controls available if the browser blocks playback.
  });
});
demo.addEventListener("ended", () => {
  demo.controls = false;
  playDemo.hidden = false;
});
new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting && !document.fullscreenElement) demo.pause();
}).observe(demo);

const drawings = [...document.querySelectorAll(".guide li svg")];
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const visible = new Set();
// Each drawing starts on entry, even while a neighboring step is playing.
const playback = new Map();

function updatePlayback() {
  for (const svg of drawings) {
    const enabled = visible.has(svg) && !document.hidden && !reduced.matches;
    if (enabled && !playback.has(svg)) {
      const session = {};
      playback.set(svg, session);
      play(svg, session);
    } else if (!enabled && playback.has(svg)) {
      clearTimeout(playback.get(svg).restart);
      playback.delete(svg);
      svg.classList.remove("playing");
      svg.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
    }
  }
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

async function play(svg, session) {
  svg.classList.add("playing");
  if (svg === outline.svg) outline.trace();
  const animations = svg.getAnimations({ subtree: true });
  try {
    await Promise.all(animations.map(animation => animation.finished));
  } catch {
    // Leaving the viewport cancels the current pass.
    return;
  }
  if (playback.get(svg) !== session) return;
  svg.classList.remove("playing");
  const pause = svg.classList.contains("detection") ? 60 : 550;
  if (animations.length) session.restart = setTimeout(() => play(svg, session), pause);
}

// Separate entry and exit thresholds avoid restarting on small scroll reversals.
const observer = new IntersectionObserver(entries => {
  for (const { target, intersectionRatio } of entries) {
    if (intersectionRatio >= 0.25) visible.add(target);
    else if (intersectionRatio < 0.05) visible.delete(target);
  }
  updatePlayback();
}, { threshold: [0.05, 0.25] });

drawings.forEach(svg => observer.observe(svg));
document.addEventListener("visibilitychange", updatePlayback);
reduced.addEventListener("change", updatePlayback);

// The walkthrough is streamed on demand. All four illustrated steps work offline.
function syncDemo() {
  demo.closest(".walkthrough").hidden = !navigator.onLine;
}
window.addEventListener("online", syncDemo);
window.addEventListener("offline", syncDemo);
syncDemo();
