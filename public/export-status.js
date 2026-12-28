// Keep the live region outside the inert editor. Reuse the preview canvases
// so a progress update never needs a second high-resolution render.
export function exportStatus(total) {
  const panel = document.getElementById("exportStatus");
  const stack = panel.querySelector(".exportStack");
  const title = panel.querySelector("strong");
  const caption = panel.querySelector("span");
  const progress = panel.querySelector("progress");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const count = total === 1 ? "1 slide" : total + " slides";
  clearTimeout(hideTimer);
  panel.onclick = null;
  stack.replaceChildren();
  progress.max = total;
  progress.value = 0;
  panel.dataset.state = "working";
  title.textContent = total === 1 ? "Exporting slide…" : "Exporting slides…";
  panel.hidden = false;
  function arrange(done) {
    const cards = [...stack.children];
    cards.forEach((card, i) => {
      const offset = i - (cards.length - 1) / 2;
      card.style.transform =
        "translate(" +
        offset * (done ? 47 : 14) +
        "px," +
        Math.abs(offset) * (done ? 8 : 3) +
        "px) rotate(" +
        offset * (done ? 12 : 6) +
        "deg)";
    });
  }
  return {
    start(source, index) {
      caption.textContent = "PNG · " + index + " of " + total;
      const card = document.createElement("canvas");
      card.width = source.width;
      card.height = source.height;
      card.getContext("2d").drawImage(source, 0, 0);
      if (stack.children.length === 3) stack.firstChild.remove();
      stack.append(card);
      arrange(false);
      if (!reduce)
        card.animate(
          [
            { opacity: 0, translate: "0 12px", scale: 0.88 },
            { opacity: 1, translate: "0 0", scale: 1 },
          ],
          { duration: 190, easing: "cubic-bezier(.2,.8,.2,1)" },
        );
    },
    encoded(index) {
      progress.value = index;
      if (index === total) caption.textContent = count + " ready";
    },
    finish(result) {
      const hide = () => {
        panel.hidden = true;
        stack.replaceChildren();
      };
      if (result === "cancelled") return hide();
      const error = result === "error";
      panel.dataset.state = error
        ? "error"
        : result === "fallback"
          ? "fallback"
          : "done";
      arrange(true);
      title.textContent = error ? "Export failed" : "Export complete";
      const file = total === 1 ? "PNG" : "ZIP";
      caption.textContent = error
        ? total === 1
          ? "Try a smaller image size."
          : "Try exporting one slide at a time."
        : result === "shared"
          ? count + " shared"
          : result === "fallback"
            ? "Sharing unavailable. Downloading " + file + " instead."
            : file + " download started";
      panel.onclick = hide;
      hideTimer = setTimeout(
        hide,
        error || result === "fallback" ? 3500 : 1600,
      );
    },
  };
}
let hideTimer;
