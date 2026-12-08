import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, label } from "@/lib/format";
import { DOC_KINDS } from "@/lib/services/documents";
import { Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";
import { size } from "@/components/documents";

export default async function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  await requirePermission("documents.view");
  const sp = await searchParams;
  const kind = DOC_KINDS.find((k) => k === first(sp.kind)) ?? null;
  const q = first(sp.q) ?? null;
  const page = pageFrom(sp.page);
  const rows = await query<{ id: string; kind: string; title: string; file_name: string; size_bytes: number; created_at: string; customer_id: string; name: string; booking_id: string | null; staff: string | null }>(
    `SELECT d.id, d.kind, d.title, d.file_name, d.size_bytes, d.created_at::text, d.customer_id, c.name, d.booking_id, u.name AS staff
       FROM crm.documents d JOIN crm.customers c ON c.id = d.customer_id LEFT JOIN auth.users u ON u.id = d.uploaded_by
      WHERE ($1::text IS NULL OR d.kind = $1)
        AND ($2::text IS NULL OR d.title ILIKE '%' || $2 || '%' OR c.name ILIKE '%' || $2 || '%' OR c.phone ILIKE '%' || $2 || '%')
      ORDER BY d.created_at DESC LIMIT $3 OFFSET $4`,
    [kind, q, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]);
  return (
    <>
      <PageHeader title="Documents" subtitle="Passports, tickets, vouchers and other files. Upload from a customer or booking page. Invoices and vouchers are on each booking." action={
        <form className="flex gap-2">
          <select name="kind" defaultValue={kind ?? ""} className="input w-40" aria-label="Type">
            <option value="">All types</option>
            {DOC_KINDS.map((k) => <option key={k} value={k}>{label(k)}</option>)}
          </select>
          <input name="q" defaultValue={q ?? ""} placeholder="Title, customer, phone…" className="input w-60" aria-label="Search" />
          <button className="btn-outline">Search</button>
        </form>} />
      <Card>
        {rows.length === 0 ? <Empty>No documents found.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Document</th><th className="th">Type</th><th className="th">Customer</th><th className="th">Booking</th><th className="th">Size</th><th className="th">Uploaded</th></tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((d) => (
              <tr key={d.id} className="hover:bg-neutral-50">
                <td className="td"><a href={`/files/documents/${d.id}`} className="font-semibold hover:underline">{d.title}</a><div className="text-xs text-neutral-500">{d.file_name}</div></td>
                <td className="td">{label(d.kind)}</td>
                <td className="td"><Link href={`/customers/${d.customer_id}`} className="hover:underline">{d.name}</Link></td>
                <td className="td">{d.booking_id ? <Link href={`/bookings/${d.booking_id}`} className="hover:underline">#{d.booking_id}</Link> : "-"}</td>
                <td className="td">{size(d.size_bytes)}</td><td className="td">{date(d.created_at)}{d.staff ? ` · ${d.staff}` : ""}</td>
              </tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{ kind: kind ?? undefined, q: q ?? undefined }} />
    </>
  );
}
