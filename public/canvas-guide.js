const apple = /Mac|iPhone|iPad/.test(navigator.platform);
const mod = apple ? "⌘" : "Ctrl";
const alt = apple ? "Option" : "Alt";

// Each topic keeps the same position when switching input devices. Trackpads
// share the keyboard commands, but have their own scrolling and zoom gestures.
function topics(device) {
  const touch = device === "Touch";
  const pad = device === "Trackpad";
  const zoom = touch || pad ? "Pinch" : mod + " + Wheel";
  const drag = touch ? "Drag" : "Click + drag";
  const click = touch ? "Tap" : "Click";
  return {
    Essentials: [
      [
        "Zoom the page",
        zoom,
        touch
          ? "Spread two fingers to zoom in or pinch to zoom out. This leaves the exported slides unchanged."
          : pad
            ? "Pinch over the detail you want to inspect. Use + or − to zoom around the center."
            : "Hold " +
              mod +
              " and scroll over a detail. Use + or − to zoom around the center.",
      ],
      [
        "Pan the page",
        touch ? "Two-finger drag" : pad ? "Two-finger scroll" : "Space + Drag",
        touch
          ? "Move two fingers together to look around without moving an outline."
          : pad
            ? "Scroll in any direction over the canvas."
            : "Hold Space and drag anywhere on the canvas.",
      ],
      [
        "Fit the page",
        touch ? "Double-tap" : "0",
        touch
          ? "With Select active, double-tap empty paper away from the outlines."
          : "Bring the whole page back into view. Press F to fit just the selection.",
      ],
      [
        "Switch modes",
        touch ? "Preview slides" : "V",
        touch
          ? "Tap Preview slides to check the crops. Tap Panels to go back."
          : "Press V to switch between Panels and Preview.",
      ],
      [
        "Undo",
        touch ? "Undo arrow" : mod + " + Z",
        "Reverse the last change, including a deletion.",
      ],
      [
        "Redo",
        touch ? "Redo arrow" : mod + " + Shift + Z",
        "Restore the change you just undid.",
      ],
    ],
    Editing: [
      [
        "Select a panel",
        touch ? "Tap" : "S",
        touch
          ? "Choose Select, then tap an outline or its thumbnail."
          : "Choose Select, then click an outline or its thumbnail. Use ← and → to step through panels.",
      ],
      [
        "Adjust the crop",
        drag,
        "Drag inside the outline to move it. Drag a corner or an edge handle to resize it.",
      ],
      [
        "Change reading order",
        touch ? "Hold, then drag" : "Drag thumbnail",
        touch
          ? "Hold a thumbnail briefly, then drag it to its new position. On a wide tablet, drag the grip."
          : "Drag a thumbnail to its new position, or focus it with Tab and press " +
            alt +
            " + ↑ or ↓.",
      ],
      ...(touch
        ? [
            [
              "Show thumbnails",
              "Drag up",
              "Pull the sheet handle up for the strip or grid. Pull down for more canvas space.",
            ],
            [
              "Clear selection",
              "Tap blank paper",
              "Tap outside the outlines to hide the handles.",
            ],
          ]
        : [
            [
              "Inspect a crop",
              "Hover",
              "Rest the pointer on a thumbnail to dim the rest of the page.",
            ],
            [
              "Check the drawing",
              "Hold H",
              "Hide the outlines until you release H.",
            ],
          ]),
      [
        "Draw a rectangle",
        touch ? "Rectangle" : "R",
        "Drag between opposite corners." +
          (touch ? "" : " Hold Shift to draw a square."),
      ],
      [
        "Draw a polygon",
        touch ? "Polygon" : "P",
        click +
          " each corner, then the first point to close the outline." +
          (touch ? "" : " Enter also finishes it."),
      ],
      [
        "Undo a corner",
        touch ? "Back" : "Backspace",
        "While drawing a polygon, remove the most recent point.",
      ],
      [
        "Cancel drawing",
        touch ? "Cancel" : "Esc",
        touch
          ? "Tap Cancel to discard an unfinished polygon."
          : "Discard the unfinished outline and return to Select.",
      ],
      [
        "Add an anchor",
        touch ? "Hold an edge" : "Drag +",
        touch
          ? "Hold an edge until the magnifier appears, then drag the new point into place."
          : "Hover along a selected edge and drag the + to place a point.",
      ],
      [
        "Remove an anchor",
        touch ? "Double-tap" : "Double-click",
        (touch ? "Double-tap" : "Double-click") +
          " a polygon corner. Keep at least three points.",
      ],
      [
        "Delete a panel",
        touch ? "Trash" : "Backspace",
        touch
          ? "Select the panel and tap the trash icon."
          : "Select the panel itself first. If a point is selected, Backspace removes only that point.",
      ],
      ...(touch
        ? []
        : [
            [
              "Merge two panels",
              "Shift + Click",
              "Select a panel, Shift-click a second one, then choose Merge.",
            ],
            [
              "Keep proportions",
              "Shift + Drag",
              "Hold Shift while resizing a rectangle to keep its shape.",
            ],
            [
              "Ignore snapping",
              alt + " + Drag",
              "Hold " +
                alt +
                " while drawing, moving or resizing to ignore nearby edges.",
            ],
          ]),
    ],
    Preview: [
      [
        "Browse slides",
        touch ? "Swipe" : pad ? "Two-finger swipe" : "← / →",
        touch
          ? "Swipe sideways with one finger."
          : pad
            ? "Swipe horizontally over the slide."
            : "Use the arrow keys or click the dots below the slide.",
      ],
      [
        "Scale the artwork",
        zoom,
        touch || pad
          ? "Pinch over the slide to change the size of the drawing in the export."
          : "Hold " +
            mod +
            " and scroll over the slide to resize the drawing in the export.",
      ],
      [
        "Position the artwork",
        touch ? "Two-finger drag" : drag,
        touch
          ? "Move two fingers together to reposition the drawing."
          : "Drag within the slide. Hold " +
            alt +
            " to ignore center snapping.",
      ],
      [
        "Change the frame",
        "Aspect ratio",
        "Choose a preset or enter custom dimensions. The frame changes for all slides.",
      ],
      [
        "Reset a crop",
        "•••",
        "Open the thumbnail menu and choose Reset scale and position to restore automatic framing.",
      ],
      [
        "Save slides",
        "Export",
        "Export the full sequence or choose Save slide from a thumbnail’s ••• menu.",
      ],
    ],
  };
}

const launcher = document.getElementById("helpButton");
const dialog = document.getElementById("canvasGuide");
const devices = dialog.querySelector(".help-devices");
const sections = dialog.querySelector(".help-sections");
const content = dialog.querySelector(".help-content");
let device = matchMedia("(pointer: coarse)").matches
  ? "Touch"
  : "Mouse + keyboard";
let section;

function group(container, names, select) {
  for (const name of names) {
    const button = document.createElement("button");
    button.textContent = name;
    button.onclick = () => {
      select(name);
      render();
    };
    container.append(button);
  }
}
group(
  devices,
  ["Mouse + keyboard", "Trackpad", "Touch"],
  (name) => (device = name),
);
group(sections, Object.keys(topics(device)), (name) => (section = name));

function render() {
  for (const button of dialog.querySelectorAll("[role=group] button"))
    button.setAttribute(
      "aria-pressed",
      button.textContent === section || button.textContent === device,
    );
  const items = topics(device)[section];
  content.setAttribute("aria-label", section + " · " + device);
  content.replaceChildren(
    ...items.map(([name, gesture, description]) => {
      const item = document.createElement("article");
      const title = document.createElement("h3");
      title.textContent = name;
      const keys = document.createElement("div");
      for (const part of gesture.split(" + ")) {
        const key = document.createElement("kbd");
        key.textContent = part;
        keys.append(key);
      }
      const text = document.createElement("p");
      text.textContent = description;
      item.append(title, keys, text);
      return item;
    }),
  );
  content.scrollTop = 0;
}

function openGuide() {
  section = "Essentials";
  launcher.focus({ preventScroll: true });
  dialog.showModal();
  render();
}
// Keep the modal and its backdrop mounted until the drawer is offscreen.
async function closeGuide() {
  if (!dialog.open || dialog.classList.contains("closing")) return;
  dialog.classList.add("closing");
  await Promise.allSettled(
    dialog.getAnimations().map((motion) => motion.finished),
  );
  dialog.close();
  dialog.classList.remove("closing");
}
dialog.oncancel = (e) => {
  e.preventDefault();
  closeGuide();
};
launcher.onclick = openGuide;
dialog.querySelector(".help-close").onclick = closeGuide;
dialog.onclick = (e) => {
  if (e.target === dialog) closeGuide();
};
dialog.onkeydown = (e) => {
  if (!dialog.open) return;
  e.stopPropagation();
  if (e.key === "?" && !e.repeat) closeGuide();
};
dialog.onpaste = (e) => {
  if (dialog.open) e.stopPropagation();
};
window.addEventListener("keydown", (e) => {
  const editor = document.getElementById("editor");
  if (
    e.key !== "?" ||
    e.repeat ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    editor.hidden ||
    editor.inert ||
    dialog.open ||
    e.target.matches("input,select")
  )
    return;
  e.preventDefault();
  openGuide();
});
