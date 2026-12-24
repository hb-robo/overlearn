// The practice reminder on Next up: a soft beep every so often while you
// play, to bring you back to your focus goal. Markup only; the sound and the
// scheduling live in client.js (setupReminder), and the row is hidden
// without JS since there's nothing to run.
import { html } from "../lib/html.js";

const REMINDER_EVERY = [10, 20, 30, 60, 120, 300];
const label = (s) => (s < 60 ? `${s} seconds` : s === 60 ? "1 minute" : `${s / 60} minutes`);

export function reminderRow() {
  // On a phone the card folds to one line (data-r-fold, opened by
  // /app.js on wide screens); the summary says what state it is in.
  return html`<section class="rb jsonly" data-reminder aria-labelledby="rb-h">
  <details class="rb-fold" data-r-fold open>
  <summary><h2 id="rb-h">Practice reminder</h2><span class="small muted" data-r-state>off · every 20 seconds</span></summary>
  <p class="small muted" data-r-help>A soft beep during your match to bring you back to your goal. Keep this tab open while you play.</p>
  <p class="rb-goal" data-r-goal hidden></p>
  <div class="rb-clock" data-r-clock hidden>
    <svg viewBox="0 0 40 40" width="64" height="64" aria-hidden="true"><circle class="rb-face" cx="20" cy="20" r="19"/><circle class="rb-wedge" data-r-wedge cx="20" cy="20" r="8" transform="rotate(-90 20 20)"/></svg>
    <div><b class="num" data-r-title>0:20</b><span class="small muted">until the next beep</span></div>
  </div>
  <div class="rb-ctl">
    <label class="small muted">Every <select data-r-every aria-label="Beep every">${REMINDER_EVERY.map((s) => html`<option value="${s}"${s === 20 ? " selected" : ""}>${label(s)}</option>`)}</select></label>
    <label class="small muted">Volume <input type="range" min="0" max="100" value="35" data-r-vol aria-label="Beep volume"></label>
  </div>
  <div class="rb-go"><button type="button" class="btn solid" data-r-go>Start beeping</button><button type="button" class="rb-test small" data-r-test>Test the sound</button></div>
  </details>
</section>`;
}
