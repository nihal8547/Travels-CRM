import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { after } from "next/server";
import { query, queryOne } from "./db";
import { FormError, NotFoundError, isRealDate } from "./forms";
import { tooManyAttempts } from "./rate-limit";

// ---- API keys ----
export function newApiKey() {
  const key = "tdk_" + randomBytes(24).toString("base64url");
  return { key, prefix: key.slice(0, 12), hash: hashKey(key) };
}
export function hashKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

export type Scope = "read" | "write" | "form";
export type ApiClient = { keyId: number; name: string; scope: Scope; actorId: number | null };

const RATE_PER_MINUTE = Number(process.env.API_RATE_PER_MINUTE ?? 120);

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function authenticate(req: Request, need: Scope, keyOverride?: string): Promise<ApiClient> {
  const header = req.headers.get("authorization") ?? "";
  const key = keyOverride ?? (header.startsWith("Bearer ") ? header.slice(7).trim() : req.headers.get("x-api-key")?.trim() ?? "");
  if (!key.startsWith("tdk_") || key.length > 100) throw new ApiError(401, "Missing or invalid API key");
  const hash = hashKey(key);
  const row = await queryOne<{ id: string; name: string; scope: Scope; created_by: string | null; stale: boolean }>(
    `SELECT k.id, k.name, k.scope, k.created_by,
            (k.last_used_at IS NULL OR k.last_used_at < now() - interval '1 minute') AS stale
       FROM auth.api_keys k LEFT JOIN auth.users u ON u.id = k.created_by
      WHERE k.key_hash = $1 AND k.revoked_at IS NULL AND (u.id IS NULL OR u.active)`, [hash]);
  if (!row) throw new ApiError(401, "Missing or invalid API key");
  if (tooManyAttempts(`api|${row.id}`, RATE_PER_MINUTE, 60_000)) throw new ApiError(429, "Rate limit exceeded. Try again in a minute.");
  // Form keys are public (they sit in a website's HTML), so they can only create enquiries.
  if (need === "form" ? row.scope !== "form" : row.scope === "form") throw new ApiError(403, "This key can't be used here");
  if (need === "write" && row.scope !== "write") throw new ApiError(403, "This API key is read-only");
  // "Last used" is written at most once a minute per key, after the response.
  if (row.stale) after(() => query("UPDATE auth.api_keys SET last_used_at = now() WHERE id = $1", [row.id]).catch(() => {}));
  return { keyId: Number(row.id), name: row.name, scope: row.scope, actorId: row.created_by ? Number(row.created_by) : null };
}

// ---- request helpers ----
export async function readBody(req: Request): Promise<FormData> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 64 * 1024) throw new ApiError(413, "Body too large");
  let body: unknown;
  try { body = await req.json(); } catch { throw new ApiError(400, "Body must be JSON"); }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "Body must be a JSON object");
  // The same validators as the web forms are reused, so the API and the pages follow the same rules.
  const fd = new FormData();
  for (const [k, v] of Object.entries(body)) {
    if (v === null || v === undefined) continue;
    if (typeof v === "object") throw new ApiError(400, `${k} must be a plain value`);
    fd.set(k, String(v));
  }
  return fd;
}

export function pageParams(url: URL) {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 25, 1), 100);
  const offset = Math.max(Number(url.searchParams.get("offset")) || 0, 0);
  return { limit, offset: Number.isSafeInteger(offset) ? offset : 0 };
}

export function list<T>(rows: T[], limit: number, offset: number) {
  const hasMore = rows.length > limit;
  return Response.json({ data: rows.slice(0, limit), next_offset: hasMore ? offset + limit : null });
}

export function idParam(v: string) {
  if (!/^\d{1,15}$/.test(v)) throw new ApiError(404, "Not found");
  return Number(v);
}

export function param(url: URL, k: string, max = 100) {
  const v = url.searchParams.get(k)?.trim();
  return v ? v.slice(0, max) : null;
}

export function isoDate(url: URL, k: string) {
  const v = param(url, k, 10);
  if (v && !isRealDate(v)) {
    throw new ApiError(400, `${k} must be a valid date (YYYY-MM-DD)`);
  }
  return v;
}

export function notFound(): never {
  throw new ApiError(404, "Not found");
}

// ---- wrapper: auth + consistent JSON errors ----
export function api<C>(need: "read" | "write", handler: (req: Request, client: ApiClient, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    try {
      const client = await authenticate(req, need);
      return await handler(req, client, ctx);
    } catch (err) {
      if (err instanceof ApiError) return Response.json({ error: err.message }, { status: err.status });
      if (err instanceof FormError) return Response.json({ error: err.message }, { status: 422 });
      if (err instanceof NotFoundError) return Response.json({ error: "Not found" }, { status: 404 });
      const code = (err as { code?: string })?.code;
      if (code === "23505") return Response.json({ error: "Duplicate record" }, { status: 409 });
      if (code === "23503") return Response.json({ error: "Linked record does not exist" }, { status: 422 });
      if (code === "22P02" || code === "22007" || code === "22008") return Response.json({ error: "Invalid value" }, { status: 422 });
      console.error("[api]", err);
      return Response.json({ error: "Internal error" }, { status: 500 });
    }
  };
}
