// Fetch HTML from the server and swap it into the page. The cue list and the
// per-hero sides/rounds both work this way: send() posts the form's current
// values, apply() puts the response in. Rapid changes are debounced, and only
// the newest request's answer is applied, so a slow earlier one can't
// overwrite a later one. settled() lets a submit wait for the latest answer
// and learn whether it arrived.
export function swapper({ delay = 0, send, apply }) {
  let timer = 0;
  let seq = 0;
  let last = Promise.resolve(true);
  let busy = 0;
  let lastOk = true;
  const start = () => {
    timer = 0;
    const mine = ++seq;
    busy++;
    last = (async () => {
      try {
        const res = await send();
        if (!res.ok) return false;
        const text = await res.text();
        if (mine === seq) apply(text);
        return true;
      } catch {
        return false;
      } finally {
        busy--;
      }
    })().then((ok) => {
      if (mine === seq) lastOk = ok;
      return ok;
    });
  };
  return {
    // Nothing waiting or in flight, and the newest request worked.
    inSync: () => !timer && !busy && lastOk,
    // Ask again after a pause (a burst of changes makes one request).
    refresh() {
      clearTimeout(timer);
      timer = setTimeout(start, delay);
    },
    // Resolves true once the newest request has been applied, false if it
    // failed. Sends a waiting request right away rather than waiting out
    // the pause.
    async settled() {
      if (timer) {
        clearTimeout(timer);
        start();
      }
      let p;
      let ok;
      do {
        p = last;
        ok = await p;
      } while (p !== last);
      return ok;
    },
  };
}
