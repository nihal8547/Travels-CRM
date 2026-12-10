import { requirePermission } from "@/lib/dal";
import { COMPANY_KEYS, getConfig } from "@/lib/config";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Card, PageHeader } from "@/components/ui";
import { saveCompany } from "./actions";

export default async function CompanyPage() {
  await requirePermission("company.manage");
  const cfg = await getConfig([...COMPANY_KEYS]);
  return (
    <>
      <PageHeader sub title="Company" subtitle="These details are printed on PDF invoices and travel vouchers" />
      <Card className="max-w-3xl">
        <ActionForm action={saveCompany} className="grid grid-cols-2 gap-4">
          <Field label="Company name" name="company_name" required defaultValue={cfg.company_name ?? "TravelDesk"} />
          <Field label="CR / tax number" name="company_reg_no" defaultValue={cfg.company_reg_no} />
          <Field label="Phone" name="company_phone" defaultValue={cfg.company_phone} placeholder="+974 …" />
          <Field label="Email" name="company_email" type="email" defaultValue={cfg.company_email} />
          <Field label="Address" name="company_address" type="textarea" rows={2} defaultValue={cfg.company_address} className="col-span-2" placeholder="Building, street, zone, Doha, Qatar" />
          <Field label="Note at the bottom of invoices" name="invoice_note" type="textarea" rows={2} defaultValue={cfg.invoice_note} className="col-span-2" placeholder="e.g. Bank: QNB · IBAN QA00 … · Thank you for travelling with us" />
          <div className="col-span-2"><Submit>Save</Submit></div>
        </ActionForm>
      </Card>
    </>
  );
}
