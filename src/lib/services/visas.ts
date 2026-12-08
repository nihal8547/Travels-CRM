import "server-only";
import { after } from "next/server";
import { transaction } from "../db";
import { emit } from "../events";
import { todayISO } from "../format";
import { str, num, dateStr, oneOf, id, FormError, NotFoundError } from "../forms";

export const VISA_STATUSES = ["documents_pending", "submitted", "approved", "rejected", "cancelled"] as const;
export const VISA_TYPES = ["tourist", "visit", "business", "transit", "umrah", "work", "other"] as const;
export type VisaStatus = (typeof VISA_STATUSES)[number];

// Create (no id) or update (with id) a visa application.
export async function saveVisa(fd: FormData, actorId: number | null) {
  const visaId = str(fd, "id") ? id(fd.get("id")) : null;
  const customerId = id(fd.get("customer_id"));
  const bookingId = str(fd, "booking_id") ? id(fd.get("booking_id")) : null;
  const traveller = str(fd, "traveller", { required: true, max: 120 })!;
  const country = str(fd, "country", { required: true, max: 80 })!;
  const visaType = oneOf(fd, "visa_type", VISA_TYPES, "tourist");
  const status = oneOf(fd, "status", VISA_STATUSES, "documents_pending");
  let appliedOn = dateStr(fd, "applied_on");
  let decisionOn = dateStr(fd, "decision_on");
  const visaNo = str(fd, "visa_no", { max: 60 });
  const validFrom = dateStr(fd, "valid_from");
  const validUntil = dateStr(fd, "valid_until");
  if (validFrom && validUntil && validUntil < validFrom) throw new FormError("Valid until must be after valid from.");
  const fee = num(fd, "fee", { min: 0 });
  const notes = str(fd, "notes", { max: 500 });
  const assigned = str(fd, "assigned_to") ? id(fd.get("assigned_to")) : actorId;

  // Automatic dates: submitting sets the applied date, a decision sets the decision date.
  const today = todayISO();
  if (status !== "documents_pending" && status !== "cancelled" && !appliedOn) appliedOn = today;
  if ((status === "approved" || status === "rejected") && !decisionOn) decisionOn = today;

  const res = await transaction(async (c) => {
    if (bookingId) {
      const { rows: [b] } = await c.query("SELECT 1 FROM ops.bookings WHERE id = $1 AND customer_id = $2", [bookingId, customerId]);
      if (!b) throw new FormError("That booking does not belong to this customer.");
    }
    const values = [customerId, bookingId, traveller, country, visaType, status, appliedOn, decisionOn, visaNo, validFrom, validUntil, fee, notes, assigned];
    if (visaId) {
      const { rows: [old] } = await c.query<{ status: string }>("SELECT status FROM crm.visas WHERE id = $1 FOR UPDATE", [visaId]);
      if (!old) throw new NotFoundError("Visa not found");
      await c.query(
        `UPDATE crm.visas SET customer_id=$1, booking_id=$2, traveller=$3, country=$4, visa_type=$5, status=$6, applied_on=$7,
                decision_on=$8, visa_no=$9, valid_from=$10, valid_until=$11, fee=$12, notes=$13, assigned_to=$14, updated_at=now()
          WHERE id = $15`, [...values, visaId]);
      return { id: visaId, changed: old.status !== status, created: false };
    }
    const { rows: [v] } = await c.query<{ id: string }>(
      `INSERT INTO crm.visas (customer_id, booking_id, traveller, country, visa_type, status, applied_on, decision_on, visa_no,
                              valid_from, valid_until, fee, notes, assigned_to)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, values);
    return { id: Number(v.id), changed: true, created: true };
  });

  if (res.changed) {
    after(() => emit("visa.status_changed", {
      id: res.id, customer_id: customerId, booking_id: bookingId, traveller, country, visa_type: visaType, status, valid_until: validUntil,
    }).catch((e) => console.error("[background]", e)));
  }
  return { ...res, status, traveller, country };
}

