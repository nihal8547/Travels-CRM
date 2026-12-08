"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import * as svc from "@/lib/services/visas";
import { errorMessage, type ActionState } from "@/lib/forms";
import { label } from "@/lib/format";
import { logActivity, userActor } from "@/lib/audit";

export async function saveVisa(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("visas.edit");
  let res: Awaited<ReturnType<typeof svc.saveVisa>>;
  try {
    res = await svc.saveVisa(fd, user.id);
  } catch (e) {
    return { error: errorMessage(e) };
  }
  logActivity(userActor(user), res.created ? "create" : "update", "visa", res.id,
    `${res.created ? "Added" : "Updated"} ${res.country} visa for ${res.traveller} (${label(res.status)})`);
  revalidatePath("/visas");
  revalidatePath(`/customers/${fd.get("customer_id")}`);
  if (fd.get("booking_id")) revalidatePath(`/bookings/${fd.get("booking_id")}`);
  if (res.created) redirect(`/visas/${res.id}`);
  revalidatePath(`/visas/${res.id}`);
  return { ok: "Saved." };
}
