"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import * as svc from "@/lib/services/enquiries";
import { str, num, oneOf, id, errorMessage, type ActionState } from "@/lib/forms";
import { logActivity, userActor } from "@/lib/audit";
import { todayISO } from "@/lib/format";

export async function createEnquiry(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("enquiries.edit");
  let newId: number;
  try {
    newId = (await svc.createEnquiry(fd, user.id)).id;
    logActivity(userActor(user), "create", "enquiry", newId, `Created enquiry #${newId} for ${fd.get("name")} (${fd.get("destination")})`);
  } catch (err) {
    return { error: errorMessage(err) };
  }
  redirect(`/enquiries/${newId}`);
}

export async function updateEnquiry(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("enquiries.edit");
  try {
    const enquiryId = id(fd.get("id"));
    await svc.updateEnquiry(enquiryId, fd);
    logActivity(userActor(user), "update", "enquiry", enquiryId, `Updated enquiry #${enquiryId} (status ${fd.get("status")})`);
    revalidatePath(`/enquiries/${enquiryId}`);
    return { ok: "Saved." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function markPaid(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("enquiries.pay");
  let bookingId: number;
  try {
    const enquiryId = id(fd.get("enquiry_id"));
    bookingId = (await svc.markPaid(enquiryId, fd, user.id)).booking_id;
    logActivity(userActor(user), "payment", "enquiry", enquiryId, `Took payment of ${fd.get("amount")} on enquiry #${enquiryId}, created booking #${bookingId}`);
  } catch (err) {
    return { error: errorMessage(err) };
  }
  redirect(`/bookings/${bookingId}`);
}

// Optional quotation step.
export async function addQuotation(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("quotations.edit");
  try {
    const enquiryId = id(fd.get("enquiry_id"));
    const title = str(fd, "title", { required: true, max: 160 })!;
    const amount = num(fd, "amount", { required: true, min: 0 })!;
    const details = str(fd, "details");
    await query(
      `INSERT INTO crm.quotations (enquiry_id, title, amount, details, created_by) VALUES ($1,$2,$3,$4,$5)`,
      [enquiryId, title, amount, details, user.id],
    );
    logActivity(userActor(user), "create", "quotation", enquiryId, `Added quotation "${title}" (${amount}) to enquiry #${enquiryId}`);
    revalidatePath(`/enquiries/${enquiryId}`);
    return { ok: "Quotation added." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function setQuotationStatus(fd: FormData) {
  const user = await requirePermission("quotations.edit");
  const qid = id(fd.get("id"));
  const status = oneOf(fd, "status", ["draft", "sent", "approved", "rejected"] as const);
  const row = await queryOne<{ enquiry_id: string }>(
    "UPDATE crm.quotations SET status = $2 WHERE id = $1 RETURNING enquiry_id",
    [qid, status],
  );
  if (row) {
    logActivity(userActor(user), "status", "quotation", qid, `Quotation #${qid} marked ${status}`);
    if (status === "approved") await svc.onQuotationApproved(Number(row.enquiry_id));
    revalidatePath(`/enquiries/${row.enquiry_id}`);
  }
  revalidatePath("/quotations");
}

export async function quickStatus(fd: FormData) {
  const user = await requirePermission("enquiries.edit");
  const enquiryId = id(fd.get("id"));
  const status = oneOf(fd, "status", ["new", "confirmed", "cancelled"] as const);
  await svc.setStatus(enquiryId, status);
  logActivity(userActor(user), "status", "enquiry", enquiryId, `Enquiry #${enquiryId} marked ${status}`);
  revalidatePath(`/enquiries/${enquiryId}`);
}

// Leads board: a card was dragged to another column.
export async function moveLead(enquiryId: number, status: string): Promise<ActionState> {
  try {
    const user = await requirePermission("enquiries.edit");
    const to = (["new", "follow_up", "confirmed", "cancelled"] as const).find((s) => s === status);
    if (!to || !Number.isSafeInteger(enquiryId) || enquiryId <= 0) return { error: "Can't move it there." };
    await svc.moveStatus(enquiryId, to, todayISO());
    logActivity(userActor(user), "status", "enquiry", enquiryId, `Lead #${enquiryId} moved to ${to.replace("_", "-")} on the board`);
    revalidatePath("/enquiries");
    revalidatePath(`/enquiries/${enquiryId}`);
    return { ok: "Moved." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
