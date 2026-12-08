import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, money } from "@/lib/format";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, pageFrom } from "@/components/pager";

export default async function QuotationsPage({ searchParams }: PageProps<"/quotations">) {
  await requirePermission("quotations.view");
  const page = pageFrom((await searchParams).page);
  const rows = await query<{ id: string; enquiry_id: string; name: string; title: string; amount: string; status: string; created_at: string }>(
    `SELECT q.id, q.enquiry_id, c.name, q.title, q.amount, q.status, q.created_at::text
       FROM crm.quotations q JOIN crm.enquiries e ON e.id = q.enquiry_id JOIN crm.customers c ON c.id = e.customer_id
      ORDER BY q.created_at DESC LIMIT $1 OFFSET $2`, [PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]);
  return (
    <>
      <PageHeader title="Quotations" subtitle="Optional. Add a quotation from an enquiry only when a customer asks for one." />
      <Card>
        {rows.length === 0 ? <Empty>No quotations. Most enquiries go straight to payment.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Date</th><th className="th">Customer</th><th className="th">Quotation</th><th className="th">Amount</th><th className="th">Status</th></tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((q) => (
              <tr key={q.id} className="hover:bg-neutral-50"><td className="td">{date(q.created_at)}</td>
                <td className="td"><Link href={`/enquiries/${q.enquiry_id}`} className="font-medium hover:underline">{q.name}</Link></td>
                <td className="td">{q.title}</td><td className="td">{money(q.amount)}</td><td className="td"><Badge value={q.status} /></td></tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{}} />
    </>
  );
}
