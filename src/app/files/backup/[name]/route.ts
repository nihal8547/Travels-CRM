import { getCurrentUser, can } from "@/lib/dal";
import { openBackup } from "@/lib/backup";
import { logActivity, userActor } from "@/lib/audit";

// Download one of the daily backup files. Needs backup.manage.
export async function GET(_req: Request, ctx: RouteContext<"/files/backup/[name]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  if (!can(user, "backup.manage")) return new Response("No access", { status: 403 });
  const { name } = await ctx.params;
  const file = await openBackup(name);
  if (!file) return new Response("Not found", { status: 404 });
  logActivity(userActor(user), "download", "backup", null, `Downloaded backup ${name}`);
  return new Response(file.stream, {
    headers: {
      "content-type": "application/octet-stream",
      "content-length": String(file.size),
      "content-disposition": `attachment; filename="${name}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
