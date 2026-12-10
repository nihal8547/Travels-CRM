import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { money } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Card, Empty, PageHeader } from "@/components/ui";
import { addPackage, togglePackage } from "./actions";

export default async function PackagesPage() {
  const user = await requirePermission("packages.view");
  const rows = await query<{ id: string; name: string; destination: string; days: number; price: string; cost: string; active: boolean; description: string | null }>(
    "SELECT id, name, destination, days, price, cost, active, description FROM ops.packages ORDER BY active DESC, name LIMIT 500");
  return (
    <>
      <PageHeader title="Packages & prices" subtitle="Standard packages and prices staff use when taking payments" />
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          {rows.length === 0 ? <Empty>No packages yet.</Empty> : (
            <table className="w-full">
              <thead><tr><th className="th">Package</th><th className="th">Destination</th><th className="th">Days</th><th className="th">Price</th><th className="th">Cost</th><th className="th">Margin</th><th className="th"></th></tr></thead>
              <tbody>{rows.map((p) => (
                <tr key={p.id} className={p.active ? "" : "text-neutral-400"}>
                  <td className="td font-medium">{p.name}{p.description && <div className="text-xs text-neutral-500">{p.description}</div>}</td>
                  <td className="td">{p.destination}</td><td className="td">{p.days}</td>
                  <td className="td font-semibold">{money(p.price)}</td><td className="td">{money(p.cost)}</td>
                  <td className="td">{money(Number(p.price) - Number(p.cost))}</td>
                  <td className="td">{can(user, "packages.edit") && <form action={togglePackage}><input type="hidden" name="id" value={p.id} /><button className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100">{p.active ? "Hide" : "Show"}</button></form>}</td>
                </tr>))}</tbody>
            </table>)}
        </Card>
        {can(user, "packages.edit") && <Card title="Add package">
          <ActionForm action={addPackage} resetOnSuccess className="grid grid-cols-2 gap-3">
            <Field label="Name" name="name" required className="col-span-2" />
            <Field label="Destination" name="destination" required />
            <Field label="Days" name="days" type="number" min={1} defaultValue={1} />
            <Field label="Selling price" name="price" type="number" min={0} step="0.01" required />
            <Field label="Cost" name="cost" type="number" min={0} step="0.01" />
            <Field label="Description" name="description" type="textarea" rows={2} className="col-span-2" />
            <div className="col-span-2"><Submit>Add package</Submit></div>
          </ActionForm>
        </Card>}
      </div>
    </>
  );
}
