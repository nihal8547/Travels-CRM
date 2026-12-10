import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { label } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Card, Empty, PageHeader } from "@/components/ui";
import { addVendor } from "../packages/actions";

export default async function VendorsPage() {
  const user = await requirePermission("vendors.view");
  const rows = await query<{ id: string; name: string; type: string; contact: string | null; phone: string | null; email: string | null; notes: string | null }>(
    "SELECT id, name, type, contact, phone, email, notes FROM ops.vendors ORDER BY type, name LIMIT 500");
  return (
    <>
      <PageHeader title="Suppliers" subtitle="Hotels, airlines, transport, visa agents and guides" />
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          {rows.length === 0 ? <Empty>No vendors yet.</Empty> : (
            <table className="w-full">
              <thead><tr><th className="th">Name</th><th className="th">Type</th><th className="th">Contact</th><th className="th">Phone</th><th className="th">Email</th></tr></thead>
              <tbody>{rows.map((v) => (
                <tr key={v.id}><td className="td font-medium">{v.name}{v.notes && <div className="text-xs text-neutral-500">{v.notes}</div>}</td>
                  <td className="td">{label(v.type)}</td><td className="td">{v.contact ?? "-"}</td><td className="td">{v.phone ?? "-"}</td><td className="td">{v.email ?? "-"}</td></tr>))}</tbody>
            </table>)}
        </Card>
        {can(user, "vendors.edit") && <Card title="Add vendor">
          <ActionForm action={addVendor} resetOnSuccess className="grid grid-cols-2 gap-3">
            <Field label="Name" name="name" required className="col-span-2" />
            <Field label="Type" name="type" required defaultValue="hotel" options={["hotel", "airline", "transport", "visa", "guide", "other"].map((t) => ({ value: t, label: label(t) }))} />
            <Field label="Contact person" name="contact" />
            <Field label="Phone" name="phone" />
            <Field label="Email" name="email" type="email" />
            <Field label="Notes" name="notes" type="textarea" rows={2} className="col-span-2" />
            <div className="col-span-2"><Submit>Add vendor</Submit></div>
          </ActionForm>
        </Card>}
      </div>
    </>
  );
}
