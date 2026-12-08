import { isRealDate } from "./forms";
import { todayISO } from "./format";

// ?from=&to= date range, defaulting to the current month (business time zone).
export function monthRange(sp: Record<string, string | string[] | undefined>) {
  const pick = (k: string) => { const v = sp[k]; const s = Array.isArray(v) ? v[0] : v; return s && isRealDate(s) ? s : null; };
  const today = todayISO();
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const last = String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0");
  let from = pick("from") ?? `${today.slice(0, 8)}01`;
  let to = pick("to") ?? `${today.slice(0, 8)}${last}`;
  if (to < from) [from, to] = [to, from];
  return { from, to, today };
}
