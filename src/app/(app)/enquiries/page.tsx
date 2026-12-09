import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, label } from "@/lib/format";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";
import { FilterBar, FilterField, SortTh, StatusCards, isoDate, parseSort } from "@/components/list-tools";

const STATUSES = [["new", "New"], ["follow_up", "Follow-up"], ["confirmed", "Confirmed"], ["booked", "Booked"], ["cancelled", "Cancelled"]] as const;
const SOURCES = ["phone", "whatsapp", "walk_in", "website", "referral", "other"] as const;
const SORTS = { customer: "coalesce(e.traveller_name, c.name)", destination: "e.destination", travel: "e.travel_date", pax: "e.pax", source: "e.source", assigned: "u.name", follow: "e.follow_up_date", status: "e.status", created: "e.created_at" };

export default async function EnquiriesPage({ searchParams }: PageProps<"/enquiries">) {
  const user = await requirePermission("enquiries.view");
  const sp = await searchParams;
  const status = STATUSES.some(([v]) => v === first(sp.status)) ? first(sp.status) : undefined;
  const q = first(sp.q);
  const source = SOURCES.find((s) => s === first(sp.source));
  const staff = /^\d{1,15}$/.test(first(sp.staff) ?? "") ? first(sp.staff) : undefined;
  const from = isoDate(first(sp.from));
  const to = isoDate(first(sp.to));
  const s = parseSort(first(sp.sort), first(sp.dir), SORTS,
    "(e.status = 'follow_up' AND e.follow_up_date IS NOT NULL) DESC, e.follow_up_date NULLS LAST, e.created_at DESC");
  const page = pageFrom(sp.page);

  // Every filter except status, so the cards show how many each status has under the same filters.
  const where = `($1::text IS NULL OR c.name ILIKE '%' || $1 || '%' OR e.traveller_name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%' OR e.destination ILIKE '%' || $1 || '%')
        AND ($2::text IS NULL OR e.source = $2) AND ($3::bigint IS NULL OR e.assigned_to = $3)
        AND ($4::date IS NULL OR e.travel_date >= $4) AND ($5::date IS NULL OR e.travel_date <= $5)`;
  const args = [q ?? null, source ?? null, staff ?? null, from ?? null, to ?? null];
  const [counts, staffList, rows] = await Promise.all([
    query<{ status: string; n: number }>(`SELECT e.status, count(*)::int AS n FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id WHERE ${where} GROUP BY e.status`, args),
    query<{ id: string; name: string }>("SELECT id, name FROM auth.users WHERE active ORDER BY name"),
    // Fetch one extra row to know if there is a next page, instead of a second count query.
    query<{ id: string; name: string; phone: string; destination: string; travel_date: string | null; pax: number; source: string; staff: string | null; status: string; follow_up_date: string | null }>(
      `SELECT e.id, coalesce(e.traveller_name, c.name) AS name, c.phone, e.destination, e.travel_date::text, e.pax, e.source, u.name AS staff, e.status, e.follow_up_date::text
         FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id
         LEFT JOIN auth.users u ON u.id = e.assigned_to
        WHERE ${where} AND ($6::text IS NULL OR e.status = $6)
        ORDER BY ${s.orderBy}
        LIMIT $7 OFFSET $8`,
      [...args, status ?? null, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]),
  ]);
  const count = (v: string) => counts.find((c) => c.status === v)?.n ?? 0;
  const hasNext = rows.length > PAGE_SIZE;
  const list = rows.slice(0, PAGE_SIZE);
  const filters = { q, source, staff, from, to };
  const params = { ...filters, status, sort: s.sort || undefined, dir: s.sort ? s.dir : undefined };

  return (
    <>
      <PageHeader title="Enquiries" subtitle="Every enquiry from phone, WhatsApp, walk-in and the website" action={can(user, "enquiries.edit") ? <Link href="/enquiries/new" className="btn">+ New Enquiry</Link> : undefined} />
      <StatusCards param="status" active={status ?? ""} params={params}
        items={[{ value: "", label: "All", count: counts.reduce((a, c) => a + c.n, 0) }, ...STATUSES.map(([v, l]) => ({ value: v, label: l, count: count(v) }))]} />
      <FilterBar keep={{ status, sort: params.sort, dir: params.dir }} active={Object.values(filters).some(Boolean)}>
        <FilterField label="Search" htmlFor="q"><input id="q" name="q" defaultValue={q} placeholder="Name, phone, destination" className="input w-64" /></FilterField>
        <FilterField label="Source" htmlFor="source"><select id="source" name="source" defaultValue={source ?? ""} className="input w-36"><option value="">Any</option>{SOURCES.map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></FilterField>
        <FilterField label="Assigned to" htmlFor="staff"><select id="staff" name="staff" defaultValue={staff ?? ""} className="input w-40"><option value="">Anyone</option>{staffList.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></FilterField>
        <FilterField label="Travel from" htmlFor="from"><input id="from" name="from" type="date" defaultValue={from} className="input" /></FilterField>
        <FilterField label="Travel to" htmlFor="to"><input id="to" name="to" type="date" defaultValue={to} className="input" /></FilterField>
      </FilterBar>
      <Card>
        {list.length === 0 ? <Empty>No enquiries found.</Empty> : (
          <table className="w-full">
            <thead><tr>
              <SortTh label="Customer" col="customer" state={s} params={params} /><SortTh label="Destination" col="destination" state={s} params={params} />
              <SortTh label="Travel date" col="travel" state={s} params={params} /><SortTh label="Pax" col="pax" state={s} params={params} />
              <SortTh label="Source" col="source" state={s} params={params} /><SortTh label="Assigned" col="assigned" state={s} params={params} />
              <SortTh label="Follow-up" col="follow" state={s} params={params} /><SortTh label="Status" col="status" state={s} params={params} />
            </tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className="row-link hover:bg-neutral-50">
                  <td className="td"><Link href={`/enquiries/${e.id}`} className="row-main font-semibold hover:underline">{e.name}</Link><div className="text-xs text-neutral-500">{e.phone}</div></td>
                  <td className="td">{e.destination}</td>
                  <td className="td">{date(e.travel_date)}</td>
                  <td className="td">{e.pax}</td>
                  <td className="td">{label(e.source)}</td>
                  <td className="td">{e.staff ?? "-"}</td>
                  <td className="td">{e.status === "follow_up" ? date(e.follow_up_date) : "-"}</td>
                  <td className="td"><Badge value={e.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Pager page={page} hasNext={hasNext} params={params} />
    </>
  );
}
