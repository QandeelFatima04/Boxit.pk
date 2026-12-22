import { existsSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Where a server-side data file lives.
 *
 * 1. The path in `envVar`, if set.
 * 2. On the VPS's release layout (/var/www/boxit/releases/<ts> beside
 *    /var/www/boxit/shared): shared/<name>, which survives deploys.
 * 3. Otherwise .data/<name> in the working directory (local development).
 */
export function sharedFile(name: string, envVar: string): string {
  const fromEnv = process.env[envVar];
  if (fromEnv) return fromEnv;
  const shared = path.resolve(process.cwd(), "../../shared");
  if (existsSync(shared) && statSync(shared).isDirectory()) return path.join(shared, name);
  return path.join(process.cwd(), ".data", name);
}
