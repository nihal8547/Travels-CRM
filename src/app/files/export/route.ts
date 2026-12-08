import { getCurrentUser, can } from "@/lib/dal";
import { EXPORTS } from "@/lib/export";
import { buildXlsx } from "@/lib/xlsx";
import { fileResponse } from "@/lib/files";
import { isRealDate } from "@/lib/forms";
import { todayISO } from "@/lib/format";
import { logActivity, userActor } from "@/lib/audit";
import { tooManyAttempts } from "@/lib/rate-limit";

// Excel export: /files/export?from=YYYY-MM-DD&to=YYYY-MM-DD&sheets=enquiries&sheets=bookings
// Needs data.export, and each sheet also needs its own view permission.
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  if (!can(user, "data.export")) return new Response("No access", { status: 403 });
  if (tooManyAttempts(`export|${user.id}`, 10, 60_000)) return new Response("Too many exports. Wait a minute.", { status: 429 });
  const url = new URL(req.url);
  const today = todayISO();
  const fromQ = url.searchParams.get("from") ?? "";
  const toQ = url.searchParams.get("to") ?? "";
  const from = isRealDate(fromQ) ? fromQ : "2000-01-01";
  const to = isRealDate(toQ) ? toQ : today;
  const asked = url.searchParams.getAll("sheets");
  const keys = Object.keys(EXPORTS).filter((k) => (asked.length === 0 || asked.includes(k)) && can(user, EXPORTS[k].perm));
  if (keys.length === 0) return new Response("Nothing to export", { status: 400 });
  // Sheets load one after another, to keep database connections free for other staff.
  const sheets = [];
  for (const k of keys) sheets.push(await EXPORTS[k].load(from, to));
  const bytes = buildXlsx(sheets);
  logActivity(userActor(user), "export", "export", null, `Exported ${keys.join(", ")} to Excel (${from} to ${to})`);
  return fileResponse(bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `traveldesk-export-${today}.xlsx`);
}
