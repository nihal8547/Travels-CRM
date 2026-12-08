import { getCurrentUser, can } from "@/lib/dal";
import { readDocument } from "@/lib/services/documents";
import { fileResponse } from "@/lib/files";

// Download one uploaded document. Needs a signed-in user with documents.view.
export async function GET(_req: Request, ctx: RouteContext<"/files/documents/[id]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  if (!can(user, "documents.view")) return new Response("No access", { status: 403 });
  const { id } = await ctx.params;
  if (!/^\d{1,15}$/.test(id)) return new Response("Not found", { status: 404 });
  const doc = await readDocument(Number(id));
  if (!doc) return new Response("Not found", { status: 404 });
  return fileResponse(doc.data, doc.mime, doc.file_name);
}
