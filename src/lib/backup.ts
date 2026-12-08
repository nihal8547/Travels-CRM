import "server-only";
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

// Daily backups are written by the "backup" service in docker-compose into a shared
// folder. The app can only read that folder (it is mounted read-only).
export const BACKUP_DIR = process.env.BACKUP_DIR ?? "/backups";
const NAME = /^traveldesk-\d{4}-\d{2}-\d{2}_\d{4}\.dump$/;

export async function listBackups(): Promise<{ ok: boolean; files: { name: string; size: number; at: Date }[] }> {
  try {
    const names = (await readdir(BACKUP_DIR)).filter((n) => NAME.test(n));
    const files = await Promise.all(names.map(async (name) => {
      const s = await stat(path.join(BACKUP_DIR, name));
      return { name, size: s.size, at: s.mtime };
    }));
    return { ok: true, files: files.sort((a, b) => b.name.localeCompare(a.name)) };
  } catch {
    return { ok: false, files: [] };
  }
}

// Only exact backup file names are accepted, so no other file can be read.
export async function openBackup(name: string) {
  if (!NAME.test(name)) return null;
  const full = path.join(BACKUP_DIR, name);
  try {
    const s = await stat(full);
    if (!s.isFile()) return null;
    return { size: s.size, stream: Readable.toWeb(createReadStream(full)) as ReadableStream<Uint8Array> };
  } catch {
    return null;
  }
}

let running = false;

// Streams a fresh pg_dump (custom format) straight to the browser. Nothing is stored on the server.
// The password goes in the environment, not the command line, so it never shows in the process list.
export async function dumpNow(): Promise<ReadableStream<Uint8Array>> {
  if (running) throw new Error("BUSY");
  const url = new URL(process.env.DATABASE_URL ?? "");
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    PGHOST: url.hostname, PGPORT: url.port || "5432", PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: url.pathname.slice(1),
    PGSSLMODE: process.env.DATABASE_SSL === "true" ? "require" : "prefer",
    // In Docker, pg_dump and its own libraries live in /opt/pg (see Dockerfile).
    ...(process.env.PG_LIB_DIR ? { LD_LIBRARY_PATH: process.env.PG_LIB_DIR } : {}),
  };
  running = true;
  const child = spawn(process.env.PG_DUMP ?? "pg_dump", ["-Fc", "--no-owner", "--no-privileges"], { env, stdio: ["ignore", "pipe", "pipe"] });
  let errText = "";
  child.stderr.on("data", (d: Buffer) => { if (errText.length < 2000) errText += d.toString(); });
  const done = () => { running = false; };
  child.on("close", done);
  child.on("error", done);
  // Wait for the first bytes (or a failure) before answering, so errors give a proper message.
  await new Promise<void>((resolve, reject) => {
    child.stdout.once("readable", () => resolve());
    child.once("error", (e) => reject(e));
    child.once("close", (code) => (code === 0 ? resolve() : reject(new Error(errText.trim() || `pg_dump exited with ${code}`))));
  });
  return Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>;
}
