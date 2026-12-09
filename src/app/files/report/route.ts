import { getCurrentUser, can } from "@/lib/dal";
import { reportPdf } from "@/lib/pdf";
import { fileResponse } from "@/lib/files";
import { monthRange } from "@/lib/range";

// Profit and loss PDF for ?from=&to= (default: this month). Needs accounts.view.
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  if (!can(user, "accounts.view")) return new Response("No access", { status: 403 });
  const url = new URL(req.url);
  const { from, to } = monthRange(Object.fromEntries(url.searchParams));
  const pdf = await reportPdf(from, to);
  return fileResponse(pdf.bytes, "application/pdf", pdf.fileName, url.searchParams.get("view") === "1");
}
