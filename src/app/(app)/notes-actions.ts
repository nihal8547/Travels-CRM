"use server";
import { revalidatePath } from "next/cache";
import { requireUser, can } from "@/lib/dal";
import { logActivity, userActor } from "@/lib/audit";
import { errorMessage, id, type ActionState } from "@/lib/forms";
import { addNote as add } from "@/lib/services/notes";

// Anyone who can see a lead, trip or customer can write a note on it.
export async function addNote(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    const kind = String(fd.get("target_kind"));
    const tid = id(fd.get("target_id"));
    const target = kind === "enquiry" && can(user, "enquiries.view") ? { enquiryId: tid }
      : kind === "booking" && can(user, "bookings.view") ? { bookingId: tid }
      : kind === "customer" && can(user, "customers.view") ? { customerId: tid } : null;
    if (!target) return { error: "You don't have access to this." };
    const res = await add(target, fd, user.id);
    logActivity(userActor(user), "note", kind, tid, `Added a ${res.kind === "note" ? "note" : `${res.kind} log`}`);
    revalidatePath(kind === "enquiry" ? `/enquiries/${tid}` : kind === "booking" ? `/bookings/${tid}` : `/customers/${tid}`);
    if (kind !== "customer") revalidatePath(`/customers/${res.customerId}`);
    return { ok: "Saved." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
