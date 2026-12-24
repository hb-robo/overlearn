// A form that is sent with fetch, so a save that fails (offline, the server
// erroring, a signed-out session) leaves the page exactly as typed instead of
// replacing it with a browser error page and an empty form on Back. Success
// and validation errors behave as a normal submit: the server's redirect is
// followed, and a rejected form is shown by sending it the normal way again
// (nothing was saved, so that costs nothing). Without JavaScript the form is
// still an ordinary POST.
import { keepsForm } from "./safe-submit-logic.js";

export class SaveFailed extends Error {}

// POSTs the form the way a submit would (the pressed button's name and value
// included). Returns the response, or throws SaveFailed when the answer means
// "try again" rather than "here is a page".
export async function send(form, submitter) {
  let res;
  try {
    // getAttribute, not form.action: a button named "action" (the review's) shadows the property.
    res = await fetch(form.getAttribute("action"), { method: "POST", body: new URLSearchParams(new FormData(form, submitter)) });
  } catch {
    throw new SaveFailed("Couldn't reach the server.");
  }
  if (keepsForm(res.status)) throw new SaveFailed(res.status === 401 || res.status === 403 ? "You've been signed out." : "The server had a problem.");
  return res;
}

// Says what went wrong above the buttons and moves focus to it; the entered
// values are untouched.
export function showFailure(form, err) {
  let box = form.querySelector("[data-save-fail]");
  if (!box) {
    box = document.createElement("div");
    box.className = "error";
    box.setAttribute("role", "alert");
    box.tabIndex = -1;
    box.dataset.saveFail = "";
    // The main save button, not the first button in document order (a fold above may hold another).
    const anchor = form.querySelector("[data-finish]") ?? form.querySelector("button[type=submit], button:not([type])");
    (anchor?.closest(".row, .actions") ?? anchor ?? form.lastElementChild).before(box);
  }
  const why = err instanceof SaveFailed ? err.message : "Something went wrong.";
  box.textContent = `${why} Nothing was saved, and everything you entered is still here. Try again in a moment.`;
  box.focus();
}

export function safeSubmit(form) {
  async function onSubmit(e) {
    // Another handler (the sides refresh in the log form) is resubmitting later.
    if (e.defaultPrevented) return;
    e.preventDefault();
    const submitter = e.submitter;
    const buttons = [...form.querySelectorAll("button")];
    try {
      // The body is read before the buttons are disabled; a disabled button
      // (the one pressed included) is left out of the form's data.
      const sending = send(form, submitter);
      for (const b of buttons) b.disabled = true;
      const res = await sending;
      if (res.redirected) return location.assign(res.url);
      // A rejected form: let the server show it the usual way.
      for (const b of buttons) b.disabled = false;
      form.removeEventListener("submit", onSubmit);
      form.requestSubmit(submitter);
    } catch (err) {
      for (const b of buttons) b.disabled = false;
      showFailure(form, err);
    }
  }
  form.addEventListener("submit", onSubmit);
}
