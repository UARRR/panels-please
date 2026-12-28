// The sheet and dock reuse the editor's controls. Restore their original
// parents on desktop, including when a tablet rotates during editing.
export function mobileDock(mobile, activeIndex, update) {
  const $ = (id) => document.getElementById(id);
  const editor = $("editor"),
    film = $("film"),
    list = $("thumbs");
  const tab = $("slidesTab"),
    style = $("style"),
    tools = $("canvasTools");
  const dock = tab.parentElement;
  const header = document.createElement("div");
  header.id = "sheetHeader";
  const group = document.createElement("div");
  group.id = "toolRow";
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  cancel.onclick = () => $("drawing").firstElementChild.click();
  const stops = () => [
    0,
    Math.min(114, innerHeight * 0.19),
    Math.min(460, innerHeight * (innerHeight <= 510 ? 0.36 : 0.48)),
  ];
  let drag,
    level = 0;
  function showActive() {
    if (level && mobile.matches)
      list.children[activeIndex()]?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
  }
  function snap(name, animate = true) {
    level = !mobile.matches || !name ? 0 : name === "grid" ? 2 : 1;
    drag = null;
    film.toggleAttribute("data-moving", !animate);
    if (level) editor.dataset.sheet = level === 2 ? "grid" : "slides";
    else delete editor.dataset.sheet;
    tab.setAttribute("aria-expanded", !!level);
    list.inert = mobile.matches && !level;
    if (mobile.matches) film.style.setProperty("--tray", stops()[level] + "px");
    else film.style.removeProperty("--tray");
    update();
    requestAnimationFrame(showActive);
  }
  function place() {
    if (mobile.matches) {
      film.prepend(header);
      $("top").lastElementChild.prepend($("helpButton"));
      header.prepend(tab);
      header.append(style);
      dock.prepend(group);
      $("pathTools").prepend(cancel);
      group.append(tools, $("context"), $("pathTools"));
      tab.setAttribute("aria-controls", "thumbs");
    } else if (header.isConnected) {
      dock.prepend(tab);
      $("loupe").before($("helpButton"));
      $("sectionTitle").after(style);
      $("hint").after(tools, $("context"), $("pathTools"));
      cancel.remove();
      header.remove();
      group.remove();
    }
    snap(null, false);
  }
  if (mobile.matches) place();
  mobile.onchange = place;
  tab.onkeydown = (e) => {
    if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    snap(
      [null, "slides", "grid"][
        Math.max(0, Math.min(2, level + (e.key === "ArrowUp" ? 1 : -1)))
      ],
    );
  };
  tab.onclick = () => snap(level ? null : "slides");
  window.addEventListener("resize", () => {
    if (mobile.matches && !drag) snap(editor.dataset.sheet, false);
  });
  list.addEventListener("transitionend", (e) => {
    if (e.target === list && e.propertyName === "height") showActive();
  });
  header.onpointerdown = (e) => {
    if (!e.isPrimary || e.button || e.target.closest("#style")) return;
    drag = {
      id: e.pointerId,
      y: e.clientY,
      start: list.offsetHeight,
      last: e.clientY,
      time: e.timeStamp,
      velocity: 0,
    };
  };
  header.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dy = drag.y - e.clientY;
    if (!drag.moved && Math.abs(dy) < 5) return;
    header.setPointerCapture(e.pointerId);
    drag.moved = true;
    const dt = e.timeStamp - drag.time;
    if (dt > 0) drag.velocity = (drag.last - e.clientY) / dt;
    drag.last = e.clientY;
    drag.time = e.timeStamp;
    film.setAttribute("data-moving", "");
    const [, strip, max] = stops();
    const h = Math.max(0, drag.start + dy);
    film.style.setProperty(
      "--tray",
      Math.min(h, max + Math.min(16, (h - max) * 0.16)) + "px",
    );
    if (h > strip + 48) editor.dataset.sheet = "grid";
    else if (h < strip + 20) editor.dataset.sheet = "slides";
  };
  header.onpointerup = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.moved) {
      drag = null;
      if (e.target === header) snap(["slides", "grid", null][level]);
      return;
    }
    const heights = stops();
    const v = e.timeStamp - drag.time < 90 ? drag.velocity : 0;
    const end = list.offsetHeight + Math.max(-170, Math.min(170, v * 135));
    const nearest = heights.reduce(
      (n, h, i) => (Math.abs(end - h) < Math.abs(end - heights[n]) ? i : n),
      0,
    );
    snap([null, "slides", "grid"][nearest]);
  };
  header.onpointercancel = header.onlostpointercapture = (e) => {
    if (drag?.id === e.pointerId) snap([null, "slides", "grid"][level]);
  };
  return snap;
}

// Leave ordinary swipes to native scrolling. A stationary hold claims the
// gesture before its first touchmove and can then travel through either layout.
export function mobileSort(list, mobile, reorder, prepare) {
  let drag;
  function start(e) {
    if (!mobile.matches || list.children.length < 2) return;
    if (e.touches?.length > 1) return cancel();
    const button = e.target.closest("button[data-index]");
    if (!button || drag) return;
    const finger = e.touches?.[0] || e;
    const s = (drag = {
      x: finger.clientX,
      y: finger.clientY,
      from: +button.dataset.index,
      row: button.parentElement,
    });
    s.timer = setTimeout(() => {
      if (s !== drag) return;
      prepare();
      s.rows = Array.from(list.children);
      s.to = s.from;
      s.left = list.scrollLeft;
      s.top = list.scrollTop;
      s.cx = s.x;
      s.cy = s.y;
      list.classList.add("sorting");
      s.row.classList.add("lifted");
      s.positions = s.rows.map((row) => [row.offsetLeft, row.offsetTop]);
      track();
    }, 300);
  }
  function track() {
    const s = drag;
    const box = list.getBoundingClientRect();
    const horizontal = list.scrollWidth > list.clientWidth;
    const edge = (p, start, end) =>
      Math.max(
        -10,
        Math.min(
          10,
          p < start + 26
            ? (p - start - 26) / 3
            : p > end - 26
              ? (p - end + 26) / 3
              : 0,
        ),
      );
    if (horizontal) list.scrollLeft += edge(s.cx, box.left, box.right);
    else list.scrollTop += edge(s.cy, box.top, box.bottom);
    const x = s.cx - s.x + list.scrollLeft - s.left,
      y = s.cy - s.y + list.scrollTop - s.top;
    s.row.style.translate = x + "px " + (horizontal ? 0 : y) + "px";
    const [ox, oy] = s.positions[s.from];
    let best = Infinity,
      target = s.from;
    s.positions.forEach(([a, b], i) => {
      const distance = (a - ox - x) ** 2 + (b - oy - y) ** 2;
      if (distance < best) {
        best = distance;
        target = i;
      }
    });
    if (target !== s.to) {
      s.to = target;
      s.rows.forEach((row, i) => {
        if (i === s.from) return;
        const j =
          i > s.from && i <= target
            ? i - 1
            : i < s.from && i >= target
              ? i + 1
              : i;
        row.style.translate =
          s.positions[j][0] -
          s.positions[i][0] +
          "px " +
          (s.positions[j][1] - s.positions[i][1]) +
          "px";
      });
    }
    s.frame = requestAnimationFrame(track);
  }
  function move(e) {
    if (!drag) return;
    const finger = e.touches?.[0] || e;
    if (!drag.rows) {
      if (Math.hypot(finger.clientX - drag.x, finger.clientY - drag.y) > 6)
        cancel();
      return;
    }
    if (e.cancelable) e.preventDefault();
    drag.cx = finger.clientX;
    drag.cy = finger.clientY;
  }
  function end(e) {
    const s = drag;
    if (!s) return;
    clearTimeout(s.timer);
    drag = null;
    if (!s.rows) return;
    if (e?.cancelable) e.preventDefault();
    cancelAnimationFrame(s.frame);
    const rects = s.rows.map((row) => row.getBoundingClientRect());
    s.row.classList.remove("lifted");
    list.classList.remove("sorting");
    s.rows.forEach((row) => row.style.removeProperty("translate"));
    if (e) {
      rects.splice(s.to, 0, ...rects.splice(s.from, 1));
      reorder(s.from, s.to);
      const suppress = (event) => {
        event.preventDefault();
        event.stopPropagation();
      };
      list.addEventListener("click", suppress, { once: true, capture: true });
      setTimeout(() => list.removeEventListener("click", suppress, true), 0);
    }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    s.rows.forEach((row, i) => {
      const box = row.getBoundingClientRect();
      const landed = i === (e ? s.to : s.from);
      row.animate(
        [
          {
            translate: rects[i].x - box.x + "px " + (rects[i].y - box.y) + "px",
            scale: landed ? 1.025 : 1,
            zIndex: landed ? 2 : 0,
          },
          { translate: "0 0", scale: 1, zIndex: landed ? 2 : 0 },
        ],
        { duration: 230, easing: "cubic-bezier(.2,.8,.2,1)" },
      );
    });
  }
  const cancel = () => end(null);
  list.addEventListener("touchstart", start, { passive: true });
  list.addEventListener("touchmove", move, { passive: false });
  list.addEventListener("touchend", end, { passive: false });
  list.addEventListener("touchcancel", cancel);
  list.addEventListener("contextmenu", (e) => {
    if (mobile.matches) e.preventDefault();
  });
  list.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" || e.button || !mobile.matches) return;
    start(e);
    if (drag) drag.row.firstElementChild.setPointerCapture(e.pointerId);
  });
  list.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "touch") move(e);
  });
  list.addEventListener("pointerup", (e) => {
    if (e.pointerType !== "touch") end(e);
  });
  window.addEventListener("resize", cancel);
  window.addEventListener("blur", cancel);
}
