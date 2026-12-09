import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { date } from "@/lib/format";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";

const TABS = [["", "All"], ["new", "New"], ["follow_up", "Follow-up"], ["confirmed", "Confirmed"], ["booked", "Booked"], ["cancelled", "Cancelled"]] as const;

export default async function EnquiriesPage({ searchParams }: PageProps<"/enquiries">) {
  const user = await requirePermission("enquiries.view");
  const sp = await searchParams;
  const status = TABS.some(([v]) => v && v === first(sp.status)) ? first(sp.status) : undefined;
  const q = first(sp.q);
  const page = pageFrom(sp.page);

  // Fetch one extra row to know if there is a next page, instead of a second count query.
  const rows = await query<{ id: string; name: string; phone: string; destination: string; travel_date: string | null; pax: number; source: string; staff: string | null; status: string; follow_up_date: string | null; created_at: string }>(
    `SELECT e.id, coalesce(e.traveller_name, c.name) AS name, c.phone, e.destination, e.travel_date::text, e.pax, e.source, u.name AS staff, e.status, e.follow_up_date::text, e.created_at::text
       FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id
       LEFT JOIN auth.users u ON u.id = e.assigned_to
      WHERE ($1::text IS NULL OR e.status = $1)
        AND ($2::text IS NULL OR c.name ILIKE '%' || $2 || '%' OR e.traveller_name ILIKE '%' || $2 || '%' OR c.phone ILIKE '%' || $2 || '%' OR e.destination ILIKE '%' || $2 || '%')
      ORDER BY (e.status = 'follow_up' AND e.follow_up_date IS NOT NULL) DESC, e.follow_up_date NULLS LAST, e.created_at DESC
      LIMIT $3 OFFSET $4`,
    [status ?? null, q ?? null, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE],
  );
  const hasNext = rows.length > PAGE_SIZE;
  const list = rows.slice(0, PAGE_SIZE);

  return (
    <>
      <PageHeader title="Enquiries" subtitle="Every enquiry from phone, WhatsApp, walk-in and the website" action={can(user, "enquiries.edit") ? <Link href="/enquiries/new" className="btn">+ New Enquiry</Link> : undefined} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {TABS.map(([v, l]) => (
          <Link key={v} href={v ? `?status=${v}` : "?"} className={`rounded-full border px-3 py-1.5 text-sm ${(status ?? "") === v ? "border-neutral-950 bg-neutral-950 text-white" : "border-neutral-300 bg-white"}`}>{l}</Link>
        ))}
        <form className="ml-auto">
          {status && <input type="hidden" name="status" value={status} />}
          <input name="q" defaultValue={q} placeholder="Search name, phone, destination" className="input w-72" />
        </form>
      </div>
      <Card>
        {list.length === 0 ? <Empty>No enquiries found.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Customer</th><th className="th">Destination</th><th className="th">Travel date</th><th className="th">Pax</th><th className="th">Source</th><th className="th">Assigned</th><th className="th">Follow-up</th><th className="th">Status</th></tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className="hover:bg-neutral-50">
                  <td className="td"><Link href={`/enquiries/${e.id}`} className="font-semibold hover:underline">{e.name}</Link><div className="text-xs text-neutral-500">{e.phone}</div></td>
                  <td className="td">{e.destination}</td>
                  <td className="td">{date(e.travel_date)}</td>
                  <td className="td">{e.pax}</td>
                  <td className="td capitalize">{e.source.replace("_", " ")}</td>
                  <td className="td">{e.staff ?? "-"}</td>
                  <td className="td">{e.status === "follow_up" ? date(e.follow_up_date) : "-"}</td>
                  <td className="td"><Badge value={e.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Pager page={page} hasNext={hasNext} params={{ status, q }} />
    </>
  );
}
