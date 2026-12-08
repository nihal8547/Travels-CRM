import { headers } from "next/headers";
import { authenticate, ApiError } from "@/lib/api";
import { createEnquiry } from "@/lib/services/enquiries";
import { FormError, errorMessage } from "@/lib/forms";
import { tooManyAttempts } from "@/lib/rate-limit";
import { logActivity } from "@/lib/audit";

// Public endpoint for a website "Enquire now" form.
// Needs a key with the "form" scope (safe to put in website HTML: it can only create enquiries).
// Accepts an HTML form post or JSON: key, name, phone, email, destination, travel_date, pax, notes.
// "company" is a hidden trap field: real visitors leave it empty, spam bots fill it in.

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};
const ALLOWED = ["name", "phone", "email", "destination", "travel_date", "pax", "notes"];

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(req: Request) {
  const wantsHtml = (req.headers.get("accept") ?? "").includes("text/html");
  const reply = (status: number, body: { ok?: boolean; error?: string; id?: number }) =>
    wantsHtml
      ? new Response(
          `<!doctype html><meta charset="utf-8"><title>Enquiry</title><body style="font-family:system-ui;padding:40px;text-align:center"><h2>${
            body.ok ? "Thank you! We received your enquiry." : "Sorry, we couldn't send your enquiry."
          }</h2><p>${body.ok ? "Our team will contact you shortly." : "Please check the form and try again."}</p></body>`,
          { status, headers: { "content-type": "text/html; charset=utf-8", ...CORS } })
      : Response.json(body, { status, headers: CORS });

  try {
    if (Number(req.headers.get("content-length") ?? 0) > 16 * 1024) return reply(413, { error: "Too large" });
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    if (tooManyAttempts(`form|${ip}`, 10, 60 * 60 * 1000)) return reply(429, { error: "Too many enquiries. Please try later." });

    let input: Record<string, unknown>;
    const type = req.headers.get("content-type") ?? "";
    if (type.includes("application/json")) input = await req.json();
    else input = Object.fromEntries((await req.formData()).entries());
    if (!input || typeof input !== "object") return reply(400, { error: "Invalid body" });

    await authenticate(req, "form", String(input.key ?? ""));
    if (input.company) return reply(200, { ok: true }); // bot: pretend it worked, save nothing

    const fd = new FormData();
    for (const k of ALLOWED) if (typeof input[k] === "string" || typeof input[k] === "number") fd.set(k, String(input[k]));
    fd.set("source", "website");
    const row = await createEnquiry(fd, null);
    logActivity({ userId: null, name: "Website form" }, "create", "enquiry", row.id, `Website enquiry #${row.id} from ${fd.get("name")} (${fd.get("destination")})`);
    return reply(201, { ok: true, id: row.id });
  } catch (err) {
    if (err instanceof ApiError) return reply(err.status, { error: err.message });
    if (err instanceof FormError) return reply(422, { error: err.message });
    return reply(500, { error: errorMessage(err) });
  }
}
