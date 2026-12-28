// The preview links only work on a local development server.
export function installTip(busy, {
  key = "panels-please:install-tip",
  editing = () => !document.getElementById("editor").hidden,
} = {}) {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const preview = local && new URLSearchParams(location.search).get("install");
  const ua = navigator.userAgent;
  const ios = preview === "ios" || (!preview && /iPhone|iPod/.test(ua));
  const android =
    preview === "android" || (!preview && /Android.*Mobile/i.test(ua));
  const installed = () =>
    document.documentElement.classList.contains("installed") ||
    matchMedia("(display-mode: standalone)").matches ||
    navigator.standalone;
  if (installed() || (!ios && !android)) return;

  const dialog = document.getElementById("installTip");
  const install = dialog.querySelector(".installNow");
  const steps = dialog.querySelector("ol");
  let promptEvent,
    timer,
    started = null,
    remaining = null,
    suppressed = false;
  const contacts = new Set();
  function optedOut() {
    try {
      return localStorage.getItem(key) === "never";
    } catch {
      return false;
    }
  }
  if (optedOut()) return;

  function reset() {
    clearTimeout(timer);
    remaining = started = null;
    contacts.clear();
  }

  function instructions() {
    const needsSafari =
      !preview && /CriOS|FxiOS|EdgiOS|OPiOS|Instagram|FBAN|FBAV/.test(ua);
    const needsChrome =
      !preview &&
      (!/Chrome\//.test(ua) ||
        /SamsungBrowser|EdgA|OPR|; wv|Instagram|FBAN|FBAV/.test(ua));
    const lines = ios
      ? [
          ...(needsSafari ? ["Open this page in <b>Safari</b>."] : []),
          'In Safari, tap <b>Share</b> <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 9H4v12h16V9h-4M12 14V2m-5 5 5-5 5 5"/></svg>. It may be under <b>More</b>.',
          "Choose <b>Add to Home Screen</b>.",
          "Leave <b>Open as Web App</b> on if shown, then tap <b>Add</b>.",
        ]
      : [
          ...(needsChrome ? ["Open this page in <b>Chrome</b>."] : []),
          "Tap the <b>⋮</b> menu in Chrome.",
          "Choose <b>Add to Home screen</b>.",
          "Tap <b>Install</b> and follow the prompts.",
        ];
    steps.innerHTML = lines.map((line) => "<li>" + line + "</li>").join("");
    steps.hidden = false;
    install.hidden = true;
    install.nextElementSibling.hidden = false;
  }
  if (android && !preview) {
    window.addEventListener("beforeinstallprompt", (event) => {
      if (suppressed || optedOut()) return;
      event.preventDefault();
      promptEvent = event;
      steps.hidden = true;
      install.hidden = false;
      install.nextElementSibling.hidden = true;
      install.disabled = false;
    });
  }
  window.addEventListener("appinstalled", () => {
    suppressed = true;
    reset();
    dialog.close();
  });
  install.onclick = async () => {
    const event = promptEvent;
    promptEvent = null;
    install.disabled = true;
    try {
      await event.prompt();
      dialog.close();
    } catch {
      instructions();
    }
  };
  dialog.querySelector(".installNever").onclick = () => {
    suppressed = true;
    try {
      localStorage.setItem(key, "never");
    } catch {
      /* Keep the preference for this page if storage is blocked. */
    }
    dialog.close();
  };
  dialog.onclick = (e) => {
    if (e.target === dialog || e.target.closest(".installClose"))
      dialog.close();
  };
  dialog.onkeydown = (e) => e.stopPropagation();
  dialog.onpaste = (e) => e.stopPropagation();

  // Count visible editor time. Activity delays an interruption, never restarts the clock.
  function resume() {
    if (remaining === null || document.hidden) return;
    started = performance.now();
    timer = setTimeout(show, remaining);
  }
  function show() {
    if (!editing() || suppressed || installed() || optedOut())
      return reset();
    if (document.hidden) return;
    if (
      contacts.size ||
      busy() ||
      document.querySelector("dialog[open], #exportStatus:not([hidden])")
    ) {
      timer = setTimeout(show, 350);
      return;
    }
    reset();
    if (!promptEvent) instructions();
    dialog.showModal();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimeout(timer);
      contacts.clear();
      if (started !== null)
        remaining = Math.max(0, remaining - (performance.now() - started));
      started = null;
    } else resume();
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (remaining !== null) contacts.add(e.pointerId);
    },
    true,
  );
  for (const type of ["pointerup", "pointercancel"]) {
    document.addEventListener(type, (e) => contacts.delete(e.pointerId), true);
  }
  return {
    opened() {
      if (suppressed || optedOut() || installed()) return;
      reset();
      remaining = 10000;
      resume();
    },
    reset,
  };
}
