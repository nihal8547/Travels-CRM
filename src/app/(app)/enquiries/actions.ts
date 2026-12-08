"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import * as svc from "@/lib/services/enquiries";
import { str, num, oneOf, id, errorMessage, type ActionState } from "@/lib/forms";

export async function createEnquiry(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("enquiries.edit");
  let newId: number;
  try {
    newId = (await svc.createEnquiry(fd, user.id)).id;
  } catch (err) {
    return { error: errorMessage(err) };
  }
  redirect(`/enquiries/${newId}`);
}

export async function updateEnquiry(_: ActionState, fd: FormData): Promise<ActionState> {
  await requirePermission("enquiries.edit");
  try {
    const enquiryId = id(fd.get("id"));
    await svc.updateEnquiry(enquiryId, fd);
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
    bookingId = (await svc.markPaid(id(fd.get("enquiry_id")), fd, user.id)).booking_id;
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
    revalidatePath(`/enquiries/${enquiryId}`);
    return { ok: "Quotation added." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function setQuotationStatus(fd: FormData) {
  await requirePermission("quotations.edit");
  const qid = id(fd.get("id"));
  const status = oneOf(fd, "status", ["draft", "sent", "approved", "rejected"] as const);
  const row = await queryOne<{ enquiry_id: string }>(
    "UPDATE crm.quotations SET status = $2 WHERE id = $1 RETURNING enquiry_id",
    [qid, status],
  );
  if (row) {
    if (status === "approved") await svc.onQuotationApproved(Number(row.enquiry_id));
    revalidatePath(`/enquiries/${row.enquiry_id}`);
  }
  revalidatePath("/quotations");
}

export async function quickStatus(fd: FormData) {
  await requirePermission("enquiries.edit");
  const enquiryId = id(fd.get("id"));
  await svc.setStatus(enquiryId, oneOf(fd, "status", ["new", "confirmed", "cancelled"] as const));
  revalidatePath(`/enquiries/${enquiryId}`);
}
