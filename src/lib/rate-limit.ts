import "server-only";

// Simple in-memory limiter (login attempts and API calls). Entries expire and the map is
// capped, so it cannot grow without limit.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const MAX_KEYS = 5000;
const hits = new Map<string, { count: number; resetAt: number }>();

export function tooManyAttempts(key: string, max = MAX_ATTEMPTS, windowMs = WINDOW_MS): boolean {
  const now = Date.now();
  if (hits.size > MAX_KEYS) {
    for (const [k, v] of hits) if (v.resetAt < now) hits.delete(k);
    if (hits.size > MAX_KEYS) hits.clear();
  }
  const entry = hits.get(key);
  if (!entry || entry.resetAt < now) {
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > max;
}

export function clearAttempts(key: string) {
  hits.delete(key);
}
