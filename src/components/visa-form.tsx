import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { label } from "@/lib/format";
import { VISA_STATUSES, VISA_TYPES } from "@/lib/services/visas";
import { saveVisa } from "@/app/(app)/visas/actions";

export type VisaRow = {
  id?: string; customer_id: string; booking_id: string | null; traveller: string; country: string; visa_type: string; status: string;
  applied_on: string | null; decision_on: string | null; visa_no: string | null; valid_from: string | null; valid_until: string | null;
  fee: string | null; notes: string | null; assigned_to: string | null;
};

export function VisaForm({ visa, bookings, staff, canEdit }: {
  visa: VisaRow; bookings: { id: string; destination: string; start_date: string }[]; staff: { id: string; name: string }[]; canEdit: boolean;
}) {
  return (
    <ActionForm action={saveVisa} className="grid grid-cols-2 gap-4 xl:grid-cols-3">
      {visa.id && <input type="hidden" name="id" value={visa.id} />}
      <input type="hidden" name="customer_id" value={visa.customer_id} />
      <Field label="Traveller name" name="traveller" required defaultValue={visa.traveller} />
      <Field label="Country" name="country" required defaultValue={visa.country} placeholder="e.g. United Kingdom" />
      <Field label="Visa type" name="visa_type" required defaultValue={visa.visa_type} options={VISA_TYPES.map((t) => ({ value: t, label: label(t) }))} />
      <Field label="Status" name="status" required defaultValue={visa.status} options={VISA_STATUSES.map((s) => ({ value: s, label: label(s) }))} />
      <Field label="Booking" name="booking_id" defaultValue={visa.booking_id} options={bookings.map((b) => ({ value: b.id, label: `#${b.id} · ${b.destination} · ${b.start_date}` }))} />
      <Field label="Handled by" name="assigned_to" defaultValue={visa.assigned_to} options={staff.map((s) => ({ value: s.id, label: s.name }))} />
      <Field label="Applied on" name="applied_on" type="date" defaultValue={visa.applied_on} />
      <Field label="Decision on" name="decision_on" type="date" defaultValue={visa.decision_on} />
      <Field label="Visa fee" name="fee" type="number" min={0} step="0.01" defaultValue={visa.fee} />
      <Field label="Visa number" name="visa_no" defaultValue={visa.visa_no} />
      <Field label="Valid from" name="valid_from" type="date" defaultValue={visa.valid_from} />
      <Field label="Valid until" name="valid_until" type="date" defaultValue={visa.valid_until} />
      <Field label="Notes" name="notes" type="textarea" defaultValue={visa.notes} className="col-span-2 xl:col-span-3" />
      {canEdit && <div className="col-span-2 xl:col-span-3"><Submit>{visa.id ? "Save visa" : "Add visa"}</Submit></div>}
    </ActionForm>
  );
}
