import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { date } from "@/lib/format";
import { Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";
import { FilterBar, FilterField, SortTh, StatusCards, parseSort } from "@/components/list-tools";

const VIEWS = [["", "All customers"], ["booked", "Have booked"], ["enquiry_only", "Enquiry only"], ["passport", "Passport expires in 6 months"]] as const;
const SORTS = { name: "c.name", phone: "c.phone", email: "c.email", passport: "c.passport_expiry", enquiries: "enquiries", bookings: "bookings" };

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  await requirePermission("customers.view");
  const sp = await searchParams;
  const view = VIEWS.find(([v]) => v && v === first(sp.view))?.[0] ?? "";
  const q = first(sp.q);
  const s = parseSort(first(sp.sort), first(sp.dir), SORTS, "c.created_at DESC");
  const page = pageFrom(sp.page);
  const base = `FROM (SELECT c.*, (SELECT count(*)::int FROM crm.enquiries e WHERE e.customer_id = c.id) AS enquiries,
                       (SELECT count(*)::int FROM ops.bookings b WHERE b.customer_id = c.id) AS bookings
                  FROM crm.customers c
                 WHERE ($1::text IS NULL OR c.name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%' OR c.email ILIKE '%' || $1 || '%')) c`;
  const [counts, rows] = await Promise.all([
    queryOne<{ all: number; booked: number; enquiry_only: number; passport: number }>(
      `SELECT count(*)::int AS all, count(*) FILTER (WHERE bookings > 0)::int AS booked,
              count(*) FILTER (WHERE bookings = 0)::int AS enquiry_only,
              count(*) FILTER (WHERE passport_expiry < current_date + 183)::int AS passport ${base}`, [q ?? null]),
    query<{ id: string; name: string; phone: string; email: string | null; passport_expiry: string | null; enquiries: number; bookings: number }>(
      `SELECT c.id, c.name, c.phone, c.email, c.passport_expiry::text, c.enquiries, c.bookings ${base}
        WHERE CASE $2 WHEN 'booked' THEN c.bookings > 0 WHEN 'enquiry_only' THEN c.bookings = 0
                      WHEN 'passport' THEN c.passport_expiry < current_date + 183 ELSE true END
        ORDER BY ${s.orderBy} LIMIT $3 OFFSET $4`,
      [q ?? null, view, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]),
  ]);
  const list = rows.slice(0, PAGE_SIZE);
  const params = { q, view: view || undefined, sort: s.sort || undefined, dir: s.sort ? s.dir : undefined };
  return (
    <>
      <PageHeader title="Customers" subtitle="Customers are created automatically from enquiries" />
      <StatusCards param="view" active={view} params={params}
        items={VIEWS.map(([v, l]) => ({ value: v, label: l, count: counts?.[v || "all"] ?? 0 }))} />
      <FilterBar keep={{ view: params.view, sort: params.sort, dir: params.dir }} active={!!q}>
        <FilterField label="Search" htmlFor="q"><input id="q" name="q" defaultValue={q} placeholder="Name, phone, email" className="input w-72" /></FilterField>
      </FilterBar>
      <Card>
        {list.length === 0 ? <Empty>No customers found.</Empty> : (
          <table className="w-full">
            <thead><tr>
              <SortTh label="Name" col="name" state={s} params={params} /><SortTh label="Phone" col="phone" state={s} params={params} />
              <SortTh label="Email" col="email" state={s} params={params} /><SortTh label="Passport expiry" col="passport" state={s} params={params} />
              <SortTh label="Enquiries" col="enquiries" state={s} params={params} /><SortTh label="Bookings" col="bookings" state={s} params={params} />
            </tr></thead>
            <tbody>{list.map((c) => (
              <tr key={c.id} className="row-link hover:bg-neutral-50">
                <td className="td"><Link href={`/customers/${c.id}`} className="row-main font-semibold hover:underline">{c.name}</Link></td>
                <td className="td">{c.phone}</td><td className="td">{c.email ?? "-"}</td>
                <td className="td">{date(c.passport_expiry)}</td><td className="td">{c.enquiries}</td><td className="td">{c.bookings}</td>
              </tr>))}
            </tbody>
          </table>
        )}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={params} />
    </>
  );
}
