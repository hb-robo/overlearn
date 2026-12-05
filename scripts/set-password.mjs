// Sets the owner login password in one step: asks for it twice with hidden
// typing, hashes it, and stores only the hash.
//   npm run set-password -- staging   # wrangler secret put OWNER_PASSWORD_HASH --env staging
//   npm run set-password -- prod
//   npm run set-password -- local     # writes .dev.vars for `npm run dev`
// Replaces the old `hash-password | wrangler secret put` pipe, where two
// programs shared the terminal: typing was visible, prompts interleaved, and a
// rejected password still sent an empty value to wrangler.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hashPassword } from "../src/lib/password.js";

const MIN_LENGTH = 12;
const target = process.argv[2];
if (!["staging", "prod", "local"].includes(target)) {
  console.error("Usage: npm run set-password -- <staging|prod|local>");
  process.exit(2);
}

let piped = ""; // unread piped input, kept between calls

// Reads one line from the terminal without echoing it. Without a terminal
// (piped input, tests) it reads the first line of stdin instead.
function readHidden(prompt, stdin = process.stdin, out = process.stderr) {
  return new Promise((resolve, reject) => {
    out.write(prompt);
    if (!stdin.isTTY) {
      stdin.setEncoding("utf8");
      const take = () => {
        const nl = piped.indexOf("\n");
        if (nl === -1) return false;
        const line = piped.slice(0, nl);
        piped = piped.slice(nl + 1);
        done(line);
        return true;
      };
      const onData = (chunk) => {
        piped += chunk;
        take();
      };
      const onEnd = () => {
        const line = piped;
        piped = "";
        done(line);
      };
      const done = (line) => {
        stdin.off("data", onData);
        stdin.off("end", onEnd);
        stdin.pause();
        out.write("\n");
        resolve(line.replace(/\r$/, ""));
      };
      if (take()) return;
      stdin.on("data", onData);
      stdin.on("end", onEnd);
      stdin.resume();
      return;
    }
    let value = "";
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    const finish = (err) => {
      stdin.setRawMode(false);
      stdin.off("data", onKey);
      stdin.pause();
      out.write("\n");
      err ? reject(err) : resolve(value);
    };
    const onKey = (s) => {
      for (const ch of s) {
        if (ch === "\r" || ch === "\n") return finish();
        if (ch === "\u0003") return finish(new Error("Cancelled."));
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else if (ch >= " ") value += ch;
      }
    };
    stdin.on("data", onKey);
    stdin.resume();
  });
}

async function main() {
  const password = await readHidden(`New owner password for ${target} (typing is hidden): `);
  if (password.length < MIN_LENGTH) throw new Error(`Use at least ${MIN_LENGTH} characters. Nothing was changed.`);
  const again = await readHidden("Same password again: ");
  if (again !== password) throw new Error("The two entries differ. Nothing was changed.");
  const hash = await hashPassword(password);

  if (target === "local") {
    const keep = existsSync(".dev.vars")
      ? readFileSync(".dev.vars", "utf8").split("\n").filter((l) => l && !l.startsWith("OWNER_PASSWORD_HASH="))
      : [];
    writeFileSync(".dev.vars", [...keep, `OWNER_PASSWORD_HASH="${hash}"`].join("\n") + "\n");
    console.error("Saved to .dev.vars. Restart `npm run dev` to use it.");
    return;
  }

  console.error(`Uploading the hash to the ${target} Worker...`);
  const r = spawnSync("npx", ["wrangler", "secret", "put", "OWNER_PASSWORD_HASH", "--env", target], {
    input: hash,
    stdio: ["pipe", "inherit", "inherit"],
    shell: process.platform === "win32",
  });
  if (r.status !== 0) throw new Error("wrangler secret put failed (see above). Run `npx wrangler login` if it asked you to log in.");
  console.error(`Done. Log in at the ${target} site's /login with that password. No redeploy needed.`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
