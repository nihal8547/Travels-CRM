import { requirePermission } from "@/lib/dal";
import { getStaff, asOptions } from "@/lib/lookups";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Card, PageHeader } from "@/components/ui";
import { createEnquiry } from "../actions";

export default async function NewEnquiryPage() {
  const user = await requirePermission("enquiries.edit");
  const staff = await getStaff();
  return (
    <>
      <PageHeader back={{ href: "/enquiries", label: "Enquiries" }} title="New enquiry" subtitle="If the phone number already exists, the enquiry is added to that customer." />
      <Card className="max-w-3xl">
        <ActionForm action={createEnquiry} className="grid grid-cols-2 gap-4">
          <Field label="Customer name" name="name" required />
          <div>
            <Field label="Phone" name="phone" required placeholder="+974 5555 1234" />
            <p className="mt-1 text-xs text-neutral-500">8-digit Qatar numbers get +974 automatically. A family member using the same phone is fine: their own name is kept on the trip and invoice.</p>
          </div>
          <Field label="Email" name="email" type="email" />
          <Field label="Source" name="source" required defaultValue="phone" options={[
            { value: "phone", label: "Phone" }, { value: "whatsapp", label: "WhatsApp" }, { value: "walk_in", label: "Walk-in" },
            { value: "website", label: "Website" }, { value: "referral", label: "Referral" }, { value: "other", label: "Other" }]} />
          <Field label="Destination" name="destination" required />
          <Field label="Travel date" name="travel_date" type="date" />
          <Field label="Travellers (pax)" name="pax" type="number" min={1} defaultValue={1} />
          <Field label="Budget" name="budget" type="number" min={0} step="0.01" />
          <Field label="Assign to" name="assigned_to" required defaultValue={String(user.id)} options={asOptions(staff)} />
          <Field label="Notes" name="notes" type="textarea" className="col-span-2" />
          <div className="col-span-2"><Submit>Save enquiry</Submit></div>
        </ActionForm>
      </Card>
    </>
  );
}
