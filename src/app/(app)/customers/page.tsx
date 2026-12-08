import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { date } from "@/lib/format";
import { Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  await requirePermission("customers.view");
  const sp = await searchParams;
  const q = first(sp.q);
  const page = pageFrom(sp.page);
  const rows = await query<{ id: string; name: string; phone: string; email: string | null; passport_expiry: string | null; enquiries: number; bookings: number }>(
    `SELECT c.id, c.name, c.phone, c.email, c.passport_expiry::text,
            (SELECT count(*)::int FROM crm.enquiries e WHERE e.customer_id = c.id) AS enquiries,
            (SELECT count(*)::int FROM ops.bookings b WHERE b.customer_id = c.id) AS bookings
       FROM crm.customers c
      WHERE ($1::text IS NULL OR c.name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%' OR c.email ILIKE '%' || $1 || '%')
      ORDER BY c.created_at DESC LIMIT $2 OFFSET $3`,
    [q ?? null, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE],
  );
  const list = rows.slice(0, PAGE_SIZE);
  return (
    <>
      <PageHeader title="Customers" subtitle="Customers are created automatically from enquiries" action={
        <form><input name="q" defaultValue={q} placeholder="Search name, phone, email" className="input w-72" /></form>} />
      <Card>
        {list.length === 0 ? <Empty>No customers found.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Name</th><th className="th">Phone</th><th className="th">Email</th><th className="th">Passport expiry</th><th className="th">Enquiries</th><th className="th">Bookings</th></tr></thead>
            <tbody>{list.map((c) => (
              <tr key={c.id} className="hover:bg-neutral-50">
                <td className="td"><Link href={`/customers/${c.id}`} className="font-semibold hover:underline">{c.name}</Link></td>
                <td className="td">{c.phone}</td><td className="td">{c.email ?? "-"}</td>
                <td className="td">{date(c.passport_expiry)}</td><td className="td">{c.enquiries}</td><td className="td">{c.bookings}</td>
              </tr>))}
            </tbody>
          </table>
        )}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{ q }} />
    </>
  );
}
