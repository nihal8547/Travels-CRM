import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, money } from "@/lib/format";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";
import { FilterBar, FilterField, SortTh, StatusCards, parseSort } from "@/components/list-tools";

const STATUSES = [["draft", "Draft"], ["sent", "Sent"], ["approved", "Approved"], ["rejected", "Rejected"]] as const;
const SORTS = { date: "q.created_at", customer: "c.name", title: "q.title", amount: "q.amount", status: "q.status" };

export default async function QuotationsPage({ searchParams }: PageProps<"/quotations">) {
  await requirePermission("quotations.view");
  const sp = await searchParams;
  const status = STATUSES.find(([v]) => v === first(sp.status))?.[0];
  const q = first(sp.q);
  const s = parseSort(first(sp.sort), first(sp.dir), SORTS, "q.created_at DESC");
  const page = pageFrom(sp.page);
  const where = `($1::text IS NULL OR c.name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%' OR q.title ILIKE '%' || $1 || '%')`;
  const from = "FROM crm.quotations q JOIN crm.enquiries e ON e.id = q.enquiry_id JOIN crm.customers c ON c.id = e.customer_id";
  const [counts, rows] = await Promise.all([
    query<{ status: string; n: number }>(`SELECT q.status, count(*)::int AS n ${from} WHERE ${where} GROUP BY q.status`, [q ?? null]),
    query<{ id: string; enquiry_id: string; name: string; title: string; amount: string; status: string; created_at: string }>(
      `SELECT q.id, q.enquiry_id, c.name, q.title, q.amount, q.status, q.created_at::text ${from}
        WHERE ${where} AND ($2::text IS NULL OR q.status = $2)
        ORDER BY ${s.orderBy} LIMIT $3 OFFSET $4`, [q ?? null, status ?? null, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]),
  ]);
  const params = { q, status, sort: s.sort || undefined, dir: s.sort ? s.dir : undefined };
  return (
    <>
      <PageHeader title="Quotations" subtitle="Optional. Add a quotation from an enquiry only when a customer asks for one." />
      <StatusCards param="status" active={status ?? ""} params={params}
        items={[{ value: "", label: "All", count: counts.reduce((a, c) => a + c.n, 0) }, ...STATUSES.map(([v, l]) => ({ value: v, label: l, count: counts.find((c) => c.status === v)?.n ?? 0 }))]} />
      <FilterBar keep={{ status, sort: params.sort, dir: params.dir }} active={!!q}>
        <FilterField label="Search" htmlFor="q"><input id="q" name="q" defaultValue={q} placeholder="Customer, phone, quotation" className="input w-72" /></FilterField>
      </FilterBar>
      <Card>
        {rows.length === 0 ? <Empty>No quotations here. Most enquiries go straight to payment.</Empty> : (
          <table className="w-full">
            <thead><tr>
              <SortTh label="Date" col="date" state={s} params={params} /><SortTh label="Customer" col="customer" state={s} params={params} />
              <SortTh label="Quotation" col="title" state={s} params={params} /><SortTh label="Amount" col="amount" state={s} params={params} />
              <SortTh label="Status" col="status" state={s} params={params} />
            </tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((r) => (
              <tr key={r.id} className="row-link hover:bg-neutral-50"><td className="td">{date(r.created_at)}</td>
                <td className="td"><Link href={`/enquiries/${r.enquiry_id}`} className="row-main font-medium hover:underline">{r.name}</Link></td>
                <td className="td">{r.title}</td><td className="td">{money(r.amount)}</td><td className="td"><Badge value={r.status} /></td></tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={params} />
    </>
  );
}
