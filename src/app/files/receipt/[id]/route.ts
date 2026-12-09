import { getCurrentUser, can } from "@/lib/dal";
import { receiptPdf } from "@/lib/pdf";
import { fileResponse } from "@/lib/files";

// PDF receipt (or refund note) for one payment. Needs a signed-in user who can see bookings and documents.
export async function GET(req: Request, ctx: RouteContext<"/files/receipt/[id]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  if (!can(user, "bookings.view") || !can(user, "documents.view")) return new Response("No access", { status: 403 });
  const { id } = await ctx.params;
  if (!/^\d{1,15}$/.test(id)) return new Response("Not found", { status: 404 });
  const pdf = await receiptPdf(Number(id));
  if (!pdf) return new Response("Not found", { status: 404 });
  const view = new URL(req.url).searchParams.get("view") === "1";
  return fileResponse(pdf.bytes, "application/pdf", pdf.fileName, view);
}
