// Prints a hash for the OWNER_PASSWORD_HASH secret. The password is read from
// stdin so it stays out of shell history:
//   npm run --silent hash-password | npx wrangler secret put OWNER_PASSWORD_HASH --env staging
// (type the password, press Enter, then Ctrl-D).
import { hashPassword } from "../src/lib/password.js";

let input = "";
process.stdin.setEncoding("utf8");
if (process.stdin.isTTY) process.stderr.write("Password, then Enter and Ctrl-D: ");
for await (const chunk of process.stdin) input += chunk;
const password = input.replace(/\r?\n$/, "");
if (password.length < 12) {
  process.stderr.write("Use at least 12 characters.\n");
  process.exit(1);
}
process.stdout.write((await hashPassword(password)) + "\n");
