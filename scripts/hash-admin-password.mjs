// Make the ADMIN_PASSWORD_HASH value for the order dashboard.
//
//   node scripts/hash-admin-password.mjs
//
// Type the password when asked (it isn't shown or saved). Put the printed line
// in the server's .env.production as ADMIN_PASSWORD_HASH=..., then restart.
// Must match the format in src/lib/admin/auth.ts.
import { randomBytes, scryptSync } from "node:crypto";
import { createInterface } from "node:readline";

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
// Hide what's typed.
rl._writeToOutput = (s) => rl.output.write(s.includes("\n") ? "\n" : "");
process.stdout.write("New admin password (12+ characters): ");
rl.question("", (password) => {
  rl.close();
  if (password.length < 12) {
    console.error("Too short: use at least 12 characters.");
    process.exit(1);
  }
  const N = 32768;
  const r = 8;
  const p = 1;
  const salt = randomBytes(16);
  const key = scryptSync(password.normalize("NFKC"), salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });
  const hash = ["scrypt", N, r, p, salt.toString("base64url"), key.toString("base64url")].join(":"); // not "$": .env files expand $NAME
  console.log(`\nADMIN_PASSWORD_HASH=${hash}`);
});
