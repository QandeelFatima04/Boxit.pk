import { appendFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";

// Every lead is appended as one JSON line to a file on the server, so a lead
// is kept even when the notification email fails.
//
// Where: $LEADS_FILE if set. Otherwise, on the VPS's release layout
// (/var/www/boxit/releases/<ts> beside /var/www/boxit/shared), shared/leads.jsonl,
// which survives deploys. Otherwise .leads/leads.jsonl in the working directory.

let resolved: Promise<string> | null = null;

async function isDir(p: string) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function leadsFile(): Promise<string> {
  if (process.env.LEADS_FILE) return process.env.LEADS_FILE;
  const shared = path.resolve(process.cwd(), "../../shared");
  if (await isDir(shared)) return path.join(shared, "leads.jsonl");
  return path.join(process.cwd(), ".leads", "leads.jsonl");
}

/** Append a lead. Resolves true once it is on disk, false if it could not be written. */
export async function saveLead(lead: Record<string, unknown>): Promise<boolean> {
  try {
    resolved ??= leadsFile();
    const file = await resolved;
    await mkdir(path.dirname(file), { recursive: true });
    // Leads hold names, emails and phone numbers: owner-only.
    await appendFile(file, JSON.stringify({ at: new Date().toISOString(), ...lead }) + "\n", {
      mode: 0o600,
    });
    return true;
  } catch (err) {
    console.error("[lead] could not save lead to disk", err);
    return false;
  }
}
