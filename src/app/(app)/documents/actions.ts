"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import * as svc from "@/lib/services/documents";
import { id, errorMessage, type ActionState } from "@/lib/forms";
import { label } from "@/lib/format";
import { logActivity, userActor } from "@/lib/audit";

function refresh(customerId: string | number, bookingId: string | number | null) {
  revalidatePath("/documents");
  revalidatePath(`/customers/${customerId}`);
  if (bookingId) revalidatePath(`/bookings/${bookingId}`);
}

export async function uploadDocument(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("documents.edit");
  try {
    const d = await svc.uploadDocument(fd, user.id);
    logActivity(userActor(user), "upload", "document", d.id, `Uploaded ${label(d.kind)} "${d.title}" for customer #${d.customerId}`);
    refresh(d.customerId, d.bookingId);
    return { ok: "Uploaded." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function deleteDocument(fd: FormData) {
  const user = await requirePermission("documents.edit");
  const docId = id(fd.get("id"));
  try {
    const d = await svc.deleteDocument(docId);
    logActivity(userActor(user), "delete", "document", docId, `Deleted document "${d.title}" of customer #${d.customer_id}`);
    refresh(d.customer_id, d.booking_id);
  } catch {
    // Already deleted (double click): nothing to do.
  }
}
