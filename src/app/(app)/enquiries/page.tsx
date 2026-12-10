import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { CURRENCY, date, label, todayISO } from "@/lib/format";
import { LeadBoard, type BoardLead } from "@/components/lead-board";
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
  const board = first(sp.layout) !== "list";

  // Every filter except status, so the cards show how many each status has under the same filters.
  const where = `($1::text IS NULL OR c.name ILIKE '%' || $1 || '%' OR e.traveller_name ILIKE '%' || $1 || '%' OR c.phone ILIKE '%' || $1 || '%' OR e.destination ILIKE '%' || $1 || '%')
        AND ($2::text IS NULL OR e.source = $2) AND ($3::bigint IS NULL OR e.assigned_to = $3)
        AND ($4::date IS NULL OR e.travel_date >= $4) AND ($5::date IS NULL OR e.travel_date <= $5)`;
  const args = [q ?? null, source ?? null, staff ?? null, from ?? null, to ?? null];
  const filters = { q, source, staff, from, to };
  if (board) return <Board user={user} where={where} args={args} filters={filters} />;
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
  const params = { ...filters, layout: "list", status, sort: s.sort || undefined, dir: s.sort ? s.dir : undefined };

  return (
    <>
      <PageHeader title="Leads" subtitle="Every enquiry from phone, WhatsApp, walk-in and the website" action={<ViewSwitch board={false} params={{ ...filters, layout: "list" }} />} />
      <StatusCards param="status" active={status ?? ""} params={params}
        items={[{ value: "", label: "All", count: counts.reduce((a, c) => a + c.n, 0) }, ...STATUSES.map(([v, l]) => ({ value: v, label: l, count: count(v) }))]} />
      <FilterBar keep={{ layout: "list", status, sort: params.sort, dir: params.dir }} active={Object.values(filters).some(Boolean)}>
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

type Filters = { q?: string; source?: string; staff?: string; from?: string; to?: string };
const qs = (p: Record<string, string | undefined>) => {
  const u = new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => !!e[1]));
  return u.toString() ? `?${u}` : "";
};

function ViewSwitch({ board, params }: { board: boolean; params: Filters & { layout?: string } }) {
  const base = { ...params, layout: undefined };
  const cls = (on: boolean) => `rounded-md px-3 py-1.5 text-sm font-semibold ${on ? "bg-neutral-950 text-white" : "text-neutral-600 hover:text-neutral-950"}`;
  return (
    <div className="flex items-center gap-1 rounded-lg border border-neutral-300 bg-white p-0.5" role="group" aria-label="View">
      <Link href={`/enquiries${qs(base)}`} aria-current={board ? "page" : undefined} className={cls(board)}>Board</Link>
      <Link href={`/enquiries${qs({ ...base, layout: "list" })}`} aria-current={!board ? "page" : undefined} className={cls(!board)}>List</Link>
    </div>
  );
}

const PER_COLUMN = 40;

// Board view: open leads by stage, plus leads won or lost in the last 30 days.
async function Board({ user, where, args, filters }: { user: Awaited<ReturnType<typeof requirePermission>>; where: string; args: (string | null)[]; filters: Filters }) {
  const today = todayISO();
  const [rows, staffList] = await Promise.all([
    query<BoardLead & { total: number; rn: number }>(
      `SELECT * FROM (
         SELECT e.id, coalesce(e.traveller_name, c.name) AS name, e.destination, e.travel_date::text, e.pax, e.budget, e.status,
                u.name AS staff, e.follow_up_date::text, e.created_at::text, b.id AS booking_id, m.balance,
                count(*) OVER (PARTITION BY e.status)::int AS total,
                row_number() OVER (PARTITION BY e.status ORDER BY
                  CASE WHEN e.status = 'follow_up' THEN e.follow_up_date END NULLS LAST, e.updated_at DESC)::int AS rn
           FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id
           LEFT JOIN auth.users u ON u.id = e.assigned_to
           LEFT JOIN ops.bookings b ON b.enquiry_id = e.id
           LEFT JOIN ops.booking_money m ON m.id = b.id
          WHERE ${where} AND (e.status IN ('new','follow_up','confirmed') OR e.updated_at >= $6::date - 30)
       ) x WHERE rn <= $7`, [...args, today, PER_COLUMN]),
    query<{ id: string; name: string }>("SELECT id, name FROM auth.users WHERE active ORDER BY name"),
  ]);
  const more: Record<string, number> = {};
  for (const r of rows) more[r.status] = r.total - Math.min(r.total, PER_COLUMN);
  const open = rows.filter((r) => ["new", "follow_up", "confirmed"].includes(r.status));
  const pipeline = open.reduce((a, r) => a + Number(r.budget ?? 0), 0);
  const active = Object.values(filters).some(Boolean);
  return (
    <>
      <PageHeader title="Leads"
        subtitle={`${open.length} open${pipeline ? ` · ${CURRENCY} ${pipeline.toLocaleString("en-US")} in budgets` : ""} · drag a card to move it · won and lost: last 30 days`}
        action={<ViewSwitch board params={filters} />} />
      <FilterBar keep={{}} active={active}>
        <FilterField label="Search" htmlFor="q"><input id="q" name="q" defaultValue={filters.q} placeholder="Name, phone, destination" className="input w-64" /></FilterField>
        <FilterField label="Assigned to" htmlFor="staff"><select id="staff" name="staff" defaultValue={filters.staff ?? ""} className="input w-40"><option value="">Anyone</option>{staffList.map((u) => <option key={u.id} value={u.id}>{u.name}{String(user.id) === u.id ? " (me)" : ""}</option>)}</select></FilterField>
        <FilterField label="Source" htmlFor="source"><select id="source" name="source" defaultValue={filters.source ?? ""} className="input w-36"><option value="">Any</option>{SOURCES.map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></FilterField>
      </FilterBar>
      <LeadBoard leads={rows} today={today} currency={CURRENCY} canEdit={can(user, "enquiries.edit")} more={more} />
    </>
  );
}
