import { isPlainClick, wasSaved } from "./log-dialog-logic.js";

// Next up: Quick log and Log a game open the log form in a dialog, so the
// page underneath (and anything running on it, like the reminder timer)
// stays put. The form is the real /log one, fetched, so the page and the
// dialog never drift. Anything unexpected falls back to the /log page.
export function setupLogDialog(dlg, setupLog) {
  const body = dlg.querySelector("[data-ld-body]");
  const note = document.querySelector("[data-ld-note]");
  const parse = (text) => new DOMParser().parseFromString(text, "text/html");
  function show(doc) {
    const src = doc.querySelector("form[data-log]");
    if (!src) throw new Error("no log form");
    const data = doc.getElementById("ref-data");
    const form = document.importNode(src, true);
    body.replaceChildren(form);
    setupLog(form, data ? JSON.parse(data.textContent) : { heroes: [], maps: [] });
    form.addEventListener("submit", submit);
    const map = form.querySelector("input[name=map]");
    if (map && !map.value) map.focus();
  }
  async function submit(e) {
    e.preventDefault();
    const form = e.target;
    for (const b of form.querySelectorAll("button")) b.disabled = true;
    try {
      const res = await fetch("/log", { method: "POST", body: new URLSearchParams(new FormData(form)) });
      if (wasSaved(res.redirected, res.url)) return saved();
      show(parse(await res.text()));
    } catch {
      HTMLFormElement.prototype.submit.call(form);
    }
  }
  async function saved() {
    dlg.close();
    body.replaceChildren();
    note.textContent = "Game saved. It's in To review.";
    note.hidden = false;
    try {
      // Only the review lists: the reminder panel beside it keeps running.
      const doc = parse(await (await fetch("/")).text());
      for (const key of ["now", "earlier"]) {
        const list = document.querySelector(`.next-up [data-rq=${key}]`);
        const next = doc.querySelector(`.next-up [data-rq=${key}]`);
        if (list && next) list.replaceWith(next);
      }
    } catch { /* the list refreshes on the next visit */ }
  }
  async function open() {
    note.hidden = true;
    body.textContent = "Loading…";
    dlg.showModal();
    try {
      show(parse(await (await fetch("/log")).text()));
    } catch {
      location.href = "/log";
    }
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest('a[href="/log"]');
    if (!a || !isPlainClick(e)) return;
    e.preventDefault();
    open();
  });
  dlg.querySelector("[data-ld-close]").addEventListener("click", () => dlg.close());
}
