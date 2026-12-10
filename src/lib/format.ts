export const CURRENCY = process.env.CURRENCY ?? "QAR";

export function money(v: string | number | null | undefined) {
  const n = Number(v ?? 0);
  return `${CURRENCY} ${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function date(v: string | Date | null | undefined) {
  if (!v) return "-";
  const d = typeof v === "string" ? new Date(v.length === 10 ? v + "T00:00:00" : v) : v;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function time(v: string | null | undefined) {
  return v ? v.slice(0, 5) : "--:--";
}

export function label(v: string | null | undefined) {
  if (!v) return "-";
  return v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// Today's date as YYYY-MM-DD in the business time zone.
export function todayISO() {
  const tz = process.env.APP_TIMEZONE ?? "Asia/Qatar";
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
}

// "10 Dec 2026, 14:05" in the business time zone (for timelines and logs).
export function dateTime(v: string | Date | null | undefined) {
  if (!v) return "-";
  const d = typeof v === "string" ? new Date(v) : v;
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: process.env.APP_TIMEZONE ?? "Asia/Qatar" });
}

// Digits only, for wa.me and tel: links.
export function phoneDigits(v: string | null | undefined) {
  return (v ?? "").replace(/\D/g, "");
}
