import { getCurrentUser, can } from "@/lib/dal";
import { dumpNow } from "@/lib/backup";
import { todayISO } from "@/lib/format";
import { logActivity, userActor } from "@/lib/audit";
import { tooManyAttempts } from "@/lib/rate-limit";

// "Backup now": streams a full database backup to the browser. Needs backup.manage.
// POST only, so a link or a prefetch can never start a backup.
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  if (!can(user, "backup.manage")) return new Response("No access", { status: 403 });
  // Same-site check: the browser always sends Origin on a POST.
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || new URL(origin).host !== host) return new Response("Bad origin", { status: 403 });
  if (tooManyAttempts(`backup|${user.id}`, 3, 10 * 60_000)) return new Response("Too many backups. Wait a few minutes.", { status: 429 });
  let stream: ReadableStream<Uint8Array>;
  try {
    stream = await dumpNow();
  } catch (e) {
    const msg = (e as Error).message;
    if (msg === "BUSY") return new Response("A backup is already running. Try again in a minute.", { status: 409 });
    console.error("[backup]", msg);
    return new Response((e as NodeJS.ErrnoException).code === "ENOENT" ? "Backup tool (pg_dump) is not installed on this server." : "Backup failed. See the server log.", { status: 500 });
  }
  const stamp = `${todayISO()}_${new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: process.env.APP_TIMEZONE ?? "Asia/Qatar" }).format(new Date()).replace(":", "")}`;
  logActivity(userActor(user), "backup", "backup", null, "Downloaded a full backup (Backup now)");
  return new Response(stream, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="traveldesk-${stamp}.dump"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
