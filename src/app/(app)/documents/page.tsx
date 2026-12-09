import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, label } from "@/lib/format";
import { DOC_KINDS } from "@/lib/services/documents";
import { Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";
import { FilterBar, FilterField, SortTh, StatusCards, parseSort } from "@/components/list-tools";
import { size } from "@/components/documents";

const SORTS = { title: "d.title", kind: "d.kind", customer: "c.name", booking: "d.booking_id", size: "d.size_bytes", uploaded: "d.created_at" };

export default async function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  await requirePermission("documents.view");
  const sp = await searchParams;
  const kind = DOC_KINDS.find((k) => k === first(sp.kind));
  const q = first(sp.q);
  const s = parseSort(first(sp.sort), first(sp.dir), SORTS, "d.created_at DESC");
  const page = pageFrom(sp.page);
  const where = `($1::text IS NULL OR d.title ILIKE '%' || $1 || '%' OR c.name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%')`;
  const [counts, rows] = await Promise.all([
    query<{ kind: string; n: number }>(`SELECT d.kind, count(*)::int AS n FROM crm.documents d JOIN crm.customers c ON c.id = d.customer_id WHERE ${where} GROUP BY d.kind`, [q ?? null]),
    query<{ id: string; kind: string; title: string; file_name: string; size_bytes: number; created_at: string; customer_id: string; name: string; booking_id: string | null; staff: string | null }>(
      `SELECT d.id, d.kind, d.title, d.file_name, d.size_bytes, d.created_at::text, d.customer_id, c.name, d.booking_id, u.name AS staff
         FROM crm.documents d JOIN crm.customers c ON c.id = d.customer_id LEFT JOIN auth.users u ON u.id = d.uploaded_by
        WHERE ${where} AND ($2::text IS NULL OR d.kind = $2)
        ORDER BY ${s.orderBy} LIMIT $3 OFFSET $4`,
      [q ?? null, kind ?? null, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]),
  ]);
  const params = { kind, q, sort: s.sort || undefined, dir: s.sort ? s.dir : undefined };
  return (
    <>
      <PageHeader title="Documents" subtitle="Passports, tickets, vouchers and other files. Upload from a customer or booking page. Invoices and vouchers are on each booking." />
      <StatusCards param="kind" active={kind ?? ""} params={params}
        items={[{ value: "", label: "All", count: counts.reduce((a, c) => a + c.n, 0) }, ...DOC_KINDS.map((k) => ({ value: k, label: label(k), count: counts.find((c) => c.kind === k)?.n ?? 0 }))]} />
      <FilterBar keep={{ kind, sort: params.sort, dir: params.dir }} active={!!q}>
        <FilterField label="Search" htmlFor="q"><input id="q" name="q" defaultValue={q} placeholder="Title, customer, phone…" className="input w-72" /></FilterField>
      </FilterBar>
      <Card>
        {rows.length === 0 ? <Empty>No documents found.</Empty> : (
          <table className="w-full">
            <thead><tr>
              <SortTh label="Document" col="title" state={s} params={params} /><SortTh label="Type" col="kind" state={s} params={params} />
              <SortTh label="Customer" col="customer" state={s} params={params} /><SortTh label="Booking" col="booking" state={s} params={params} />
              <SortTh label="Size" col="size" state={s} params={params} /><SortTh label="Uploaded" col="uploaded" state={s} params={params} />
            </tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((d) => (
              <tr key={d.id} className="row-link hover:bg-neutral-50">
                <td className="td"><a href={`/files/documents/${d.id}`} className="row-main font-semibold hover:underline">{d.title}</a><div className="text-xs text-neutral-500">{d.file_name}</div></td>
                <td className="td">{label(d.kind)}</td>
                <td className="td"><Link href={`/customers/${d.customer_id}`} className="hover:underline">{d.name}</Link></td>
                <td className="td">{d.booking_id ? <Link href={`/bookings/${d.booking_id}`} className="hover:underline">#{d.booking_id}</Link> : "-"}</td>
                <td className="td">{size(d.size_bytes)}</td><td className="td">{date(d.created_at)}{d.staff ? ` · ${d.staff}` : ""}</td>
              </tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={params} />
    </>
  );
}
