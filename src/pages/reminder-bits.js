// The practice reminder on Next up: a soft beep every so often while you
// play, to bring you back to your focus goal. Markup only; the sound and the
// scheduling live in client.js (setupReminder), and the row is hidden
// without JS since there's nothing to run.
import { html } from "../lib/html.js";

export const REMINDER_EVERY = [10, 20, 30, 60, 120, 300];
const label = (s) => (s < 60 ? `${s} seconds` : s === 60 ? "1 minute" : `${s / 60} minutes`);

export function reminderRow() {
  return html`<div class="rb jsonly" data-reminder>
  <div class="rb-l"><b data-r-title>Practice reminder</b><span class="small muted" data-r-help>A soft beep during your match to bring you back to this goal. Keep this tab open while you play.</span></div>
  <div class="rb-ctl">
    <label class="small muted">Every <select data-r-every aria-label="Beep every">${REMINDER_EVERY.map((s) => html`<option value="${s}"${s === 20 ? " selected" : ""}>${label(s)}</option>`)}</select></label>
    <label class="small muted">Volume <input type="range" min="0" max="100" value="35" data-r-vol aria-label="Beep volume"></label>
  </div>
  <div class="rb-go"><button type="button" class="btn solid" data-r-go>Start beeping</button><button type="button" class="rb-test small" data-r-test>Test the sound</button></div>
</div>`;
}
