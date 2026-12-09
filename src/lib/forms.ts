// Small helpers to read and validate FormData in server actions.
export class FormError extends Error {}
export class NotFoundError extends Error {}

export function str(fd: FormData, key: string, opts: { required?: boolean; max?: number } = {}) {
  const raw = fd.get(key);
  const v = typeof raw === "string" ? raw.trim() : "";
  if (opts.required && !v) throw new FormError(`${key.replace(/_/g, " ")} is required`);
  if (v.length > (opts.max ?? 500)) throw new FormError(`${key.replace(/_/g, " ")} is too long`);
  return v || null;
}

export function num(fd: FormData, key: string, opts: { required?: boolean; min?: number } = {}) {
  const v = str(fd, key, { required: opts.required, max: 20 });
  if (v === null) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new FormError(`${key.replace(/_/g, " ")} must be a number`);
  if (opts.min !== undefined && n < opts.min) throw new FormError(`${key.replace(/_/g, " ")} must be at least ${opts.min}`);
  return n;
}

export function isRealDate(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function dateStr(fd: FormData, key: string, opts: { required?: boolean } = {}) {
  const v = str(fd, key, { required: opts.required, max: 10 });
  if (v === null) return null;
  if (!isRealDate(v)) throw new FormError(`${key.replace(/_/g, " ")} is not a valid date`);
  return v;
}

export function oneOf<T extends string>(fd: FormData, key: string, allowed: readonly T[], fallback?: T): T {
  const v = str(fd, key, { max: 40 });
  if (v && (allowed as readonly string[]).includes(v)) return v as T;
  if (fallback !== undefined) return fallback;
  throw new FormError(`${key.replace(/_/g, " ")} is invalid`);
}

export function id(v: unknown): number {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw new FormError("Invalid id");
  return n;
}

export type ActionState = { error?: string; ok?: string; secret?: string } | undefined;

export function errorMessage(err: unknown): string {
  if (err instanceof FormError) return err.message;
  if (err instanceof NotFoundError) return "Record not found.";
  const code = (err as { code?: string })?.code;
  if (code === "23505") return "This record already exists (duplicate). If you just marked it as paid, it is already done.";
  if (code === "NOTFOUND") return "Record not found.";
  if (code === "23503") return "This record is linked to other data and cannot be changed.";
  console.error(err);
  return "Something went wrong. Please try again.";
}

// Phone numbers are stored one way, so the same person is found again and WhatsApp works:
// spaces and dashes removed, 00 becomes +, and an 8-digit Qatar number gets +974.
export function normalizePhone(raw: string) {
  let p = raw.replace(/[\s\-().]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  if (/^[3-7]\d{7}$/.test(p)) p = "+974" + p;
  if (!/^\+?[0-9]{6,20}$/.test(p)) throw new FormError("phone is not valid");
  return p;
}
