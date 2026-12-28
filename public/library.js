// Separate the original files from the small records read by the home screen.
function openLibrary() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("panels-please:" + location.pathname, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("images");
      request.result.createObjectStore("drafts");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transact(db, stores, mode, run) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const result = run(...stores.map((name) => tx.objectStore(name)));
    tx.oncomplete = () => resolve(result?.result);
    tx.onabort = () => reject(tx.error);
  });
}

function thumbnail(image) {
  const canvas = document.createElement("canvas");
  const scale = 420 / Math.max(image.naturalWidth, image.naturalHeight);
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.88);
}

export function library({ load, notice, snapshot }) {
  const byId = (id) => document.getElementById(id);
  const grid = byId("recentList");
  const edit = byId("manageComics");
  const storage = openLibrary();
  let active,
    timer,
    generation = 0;
  const warning =
    "Couldn’t save on this device. Export your slides before closing.";

  function manage(enabled) {
    grid.classList.toggle("managing", enabled);
    edit.textContent = enabled ? "Done" : "Edit";
    edit.setAttribute("aria-pressed", enabled);
    for (const card of grid.children) {
      card.firstElementChild.disabled = enabled;
      card.lastElementChild.hidden = !enabled;
    }
  }
  edit.onclick = () => manage(!grid.classList.contains("managing"));

  function card(draft) {
    const item = byId("recentCard").content.firstElementChild.cloneNode(true);
    const [open, remove] = item.children;
    open.querySelector("img").src = draft.thumbnail;
    open.querySelector("strong").textContent = draft.name;
    const count = draft.state?.panels.length;
    const date = new Date(draft.updated);
    const when =
      date.toDateString() === new Date().toDateString()
        ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : date.toLocaleDateString([], { month: "short", day: "numeric" });
    open.querySelector("small").textContent =
      count == null
        ? when
        : count + (count === 1 ? " panel" : " panels") + " · " + when;
    open.onclick = async () => {
      try {
        const source = await transact(
          await storage,
          ["images"],
          "readonly",
          (images) => images.get(draft.id),
        );
        if (!source) throw Error();
        const file = new File([source.bytes], source.name, {
          type: source.type,
        });
        await load(file, null, draft);
      } catch {
        notice("Couldn’t reopen this comic. Try the original image.");
      }
    };
    remove.setAttribute("aria-label", "Remove " + draft.name);
    remove.onclick = async () => {
      if (
        !confirm(
          "Remove “" +
            draft.name +
            "” and its edits from this device? The original file won’t change.",
        )
      )
        return;
      try {
        await transact(
          await storage,
          ["images", "drafts"],
          "readwrite",
          (images, drafts) => {
            images.delete(draft.id);
            drafts.delete(draft.id);
          },
        );
        item.remove();
        if (!grid.children.length) show();
      } catch {
        notice("Couldn’t remove this comic.");
      }
    };
    return item;
  }

  async function show() {
    const version = ++generation;
    try {
      const drafts = await transact(
        await storage,
        ["drafts"],
        "readonly",
        (store) => store.getAll(),
      );
      if (version !== generation) return;
      grid.replaceChildren(
        ...drafts.sort((a, b) => b.updated - a.updated).map(card),
      );
      manage(false);
      byId("recentComics").hidden = !drafts.length;
      byId("appHome").classList.toggle("has-comics", !!drafts.length);
    } catch {
      byId("libraryNote").textContent =
        "Local saving is unavailable. Export before closing.";
    }
  }

  function flush() {
    clearTimeout(timer);
    if (!active) return Promise.resolve(true);
    const entry = active;
    const state = structuredClone(snapshot());
    const draft = { ...entry.draft, updated: Date.now(), state };
    // Queue writes per comic so closing always waits for the newest snapshot.
    entry.pending = entry.pending
      .then(async () => {
        const db = await storage;
        // WebKit can reject File objects in private IndexedDB sessions.
        // Read once, before the transaction, and only update metadata on edits.
        const source = entry.file && {
          bytes: await entry.file.arrayBuffer(),
          name: entry.file.name,
          type: entry.file.type,
        };
        await transact(
          db,
          ["drafts", "images"],
          "readwrite",
          (drafts, images) => {
            if (source) images.put(source, draft.id);
            drafts.put(draft, draft.id);
          },
        );
        entry.file = null;
        return true;
      })
      .catch(() => {
        if (entry === active) notice(warning, 6500);
        return false;
      });
    return entry.pending;
  }
  function changed() {
    if (!active) return;
    clearTimeout(timer);
    timer = setTimeout(flush, 240);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
    else if (!active) show();
  });
  window.addEventListener("pagehide", flush);
  byId("appHelp").onclick = () => byId("helpButton").click();
  const picker = byId("file");
  // A mixed image and JSON filter can hide the photo library on phones.
  if (navigator.maxTouchPoints || matchMedia("(pointer: coarse)").matches) {
    picker.accept = "image/*";
    picker.multiple = false;
  }
  byId("chooseComic").onclick = () => picker.click();
  byId("welcome").setAttribute("aria-labelledby", "appName");
  show();
  return {
    changed,
    start(file, image, existing) {
      generation++;
      const draft = existing || {
        id: crypto.randomUUID(),
        name: file.name.replace(/\.[^.]*$/, "") || "Comic",
        thumbnail: thumbnail(image),
      };
      active = {
        draft,
        file: existing ? null : file,
        pending: Promise.resolve(),
      };
      flush();
    },
    async leave() {
      if (
        !(await flush()) &&
        !confirm("The latest edits couldn’t be saved. Close anyway?")
      )
        return false;
      clearTimeout(timer);
      active = null;
      await show();
      return true;
    },
  };
}
