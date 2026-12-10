import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { date, money } from "@/lib/format";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";
import { FilterBar, FilterField, SortTh, StatusCards, isoDate, parseSort } from "@/components/list-tools";

const VIEWS = [["upcoming", "Upcoming"], ["balance", "Balance due"], ["past", "Past"], ["all", "All"]] as const;
const STATUSES = ["confirmed", "completed", "cancelled"] as const;
const SORTS = { id: "b.id", customer: "coalesce(b.traveller_name, c.name)", destination: "b.destination", dates: "b.start_date", pax: "b.pax", total: "b.total_amount", balance: "m.balance", status: "b.status" };

export default async function BookingsPage({ searchParams }: PageProps<"/bookings">) {
  await requirePermission("bookings.view");
  const sp = await searchParams;
  const view = VIEWS.find(([v]) => v === first(sp.view))?.[0] ?? "upcoming";
  const status = STATUSES.find((v) => v === first(sp.status));
  const q = first(sp.q);
  const from = isoDate(first(sp.from));
  const to = isoDate(first(sp.to));
  const s = parseSort(first(sp.sort), first(sp.dir), SORTS,
    view === "past" ? "b.start_date DESC, b.id DESC" : "b.start_date, b.id");
  const page = pageFrom(sp.page);

  const where = `($1::text IS NULL OR b.status = $1)
        AND ($2::text IS NULL OR c.name ILIKE '%' || $2 || '%' OR b.traveller_name ILIKE '%' || $2 || '%' OR c.phone ILIKE '%' || $2 || '%' OR b.destination ILIKE '%' || $2 || '%' OR b.id::text = ltrim($2, '#'))
        AND ($3::date IS NULL OR b.start_date >= $3) AND ($4::date IS NULL OR b.start_date <= $4)`;
  const args = [status ?? null, q ?? null, from ?? null, to ?? null];
  const [counts, rows] = await Promise.all([
    queryOne<{ upcoming: number; balance: number; past: number; all: number }>(
      `SELECT count(*) FILTER (WHERE b.start_date >= current_date AND b.status = 'confirmed')::int AS upcoming,
              count(*) FILTER (WHERE m.balance > 0)::int AS balance,
              count(*) FILTER (WHERE b.start_date < current_date)::int AS past,
              count(*)::int AS all
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id JOIN ops.booking_money m ON m.id = b.id
        WHERE ${where}`, args),
    query<{ id: string; name: string; destination: string; start_date: string; end_date: string | null; pax: number; total_amount: string; status: string; balance: string }>(
      `SELECT b.id, coalesce(b.traveller_name, c.name) AS name, b.destination, b.start_date::text, b.end_date::text, b.pax, b.total_amount, m.balance, b.status
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id
         JOIN ops.booking_money m ON m.id = b.id
        WHERE ${where} AND CASE $5
                WHEN 'upcoming' THEN b.start_date >= current_date AND b.status = 'confirmed'
                WHEN 'balance'  THEN m.balance > 0
                WHEN 'past'     THEN b.start_date < current_date
                ELSE true END
        ORDER BY ${s.orderBy}
        LIMIT $6 OFFSET $7`,
      [...args, view, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]),
  ]);
  const list = rows.slice(0, PAGE_SIZE);
  const filters = { status, q, from, to };
  const params = { ...filters, view, sort: s.sort || undefined, dir: s.sort ? s.dir : undefined };
  return (
    <>
      <PageHeader title="Trips" subtitle="Every booked trip. A trip is created from a lead when the customer books." />
      <StatusCards param="view" active={view} params={params}
        items={VIEWS.map(([v, l]) => ({ value: v, label: l, count: counts?.[v] ?? 0 }))} />
      <FilterBar keep={{ view, sort: params.sort, dir: params.dir }} active={Object.values(filters).some(Boolean)}>
        <FilterField label="Search" htmlFor="q"><input id="q" name="q" defaultValue={q} placeholder="Name, phone, destination, #" className="input w-64" /></FilterField>
        <FilterField label="Status" htmlFor="status"><select id="status" name="status" defaultValue={status ?? ""} className="input w-36"><option value="">Any</option>{STATUSES.map((v) => <option key={v} value={v}>{v[0].toUpperCase() + v.slice(1)}</option>)}</select></FilterField>
        <FilterField label="Trip from" htmlFor="from"><input id="from" name="from" type="date" defaultValue={from} className="input" /></FilterField>
        <FilterField label="Trip to" htmlFor="to"><input id="to" name="to" type="date" defaultValue={to} className="input" /></FilterField>
      </FilterBar>
      <Card>
        {list.length === 0 ? <Empty>No bookings here.</Empty> : (
          <table className="w-full">
            <thead><tr>
              <SortTh label="#" col="id" state={s} params={params} /><SortTh label="Customer" col="customer" state={s} params={params} />
              <SortTh label="Destination" col="destination" state={s} params={params} /><SortTh label="Dates" col="dates" state={s} params={params} />
              <SortTh label="Pax" col="pax" state={s} params={params} /><SortTh label="Total" col="total" state={s} params={params} />
              <SortTh label="Balance" col="balance" state={s} params={params} /><SortTh label="Status" col="status" state={s} params={params} />
            </tr></thead>
            <tbody>{list.map((b) => {
              const bal = Number(b.balance);
              return (
                <tr key={b.id} className="row-link hover:bg-neutral-50">
                  <td className="td"><Link href={`/bookings/${b.id}`} className="row-main font-semibold hover:underline">#{b.id}</Link></td>
                  <td className="td">{b.name}</td><td className="td">{b.destination}</td>
                  <td className="td">{date(b.start_date)}{b.end_date ? ` – ${date(b.end_date)}` : ""}</td>
                  <td className="td">{b.pax}</td><td className="td">{money(b.total_amount)}</td>
                  <td className={`td ${bal > 0 ? "font-semibold" : "text-neutral-400"}`}>{bal > 0 ? money(bal) : "Paid"}</td>
                  <td className="td"><Badge value={b.status} /></td>
                </tr>);
            })}</tbody>
          </table>
        )}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={params} />
    </>
  );
}
