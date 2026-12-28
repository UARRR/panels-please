// The OS owns the picker. Request images for Photos and a document picker
// for Files, without forcing a camera or filtering out layout sidecars.
export function imageSources(button, openFiles, multiple = false) {
  const file = document.getElementById("file");
  button.onclick = () => file.click();
  const preview =
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) &&
    new URLSearchParams(location.search).get("pwa") === "1";
  if (
    !preview &&
    !matchMedia("(pointer: coarse)").matches &&
    !navigator.maxTouchPoints
  )
    return;

  const photos = document.createElement("input");
  photos.type = "file";
  photos.accept = "image/*";
  photos.multiple = multiple;
  photos.hidden = true;
  photos.onchange = () => {
    const images = [...photos.files];
    photos.value = "";
    if (images.length) openFiles(images);
  };
  // An image-only accept list can route both controls to the same gallery.
  file.removeAttribute("accept");
  const group = document.createElement("div");
  group.className = "imageSources";
  group.setAttribute("role", "group");
  group.setAttribute(
    "aria-label",
    button.getAttribute("aria-label") || button.textContent.trim(),
  );
  button.before(group);
  button.removeAttribute("aria-label");
  button.removeAttribute("title");
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 7a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z"/></svg>Files`;
  const gallery = document.createElement("button");
  gallery.type = "button";
  gallery.className = button.className;
  gallery.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="9" r="1.5"/><path d="m4 19 5-5 3 3 5-6 4 5"/></svg>Photos`;
  gallery.onclick = () => photos.click();
  group.append(gallery, button, photos);
}
