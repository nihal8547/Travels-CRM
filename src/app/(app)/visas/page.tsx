import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { date, label, money, todayISO } from "@/lib/format";
import { VISA_STATUSES } from "@/lib/services/visas";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { FilterBar, FilterField, SortTh, StatusCards, parseSort } from "@/components/list-tools";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";

const VIEWS = [["open", "In progress"], ["pending", "Documents pending"], ["submitted", "Submitted, waiting"], ["expiring", "Expiring in 30 days"], ["approved", "Approved"], ["all", "All"]] as const;
const SORTS = { traveller: "v.traveller", country: "v.country", type: "v.visa_type", applied: "v.applied_on", valid: "v.valid_until", fee: "v.fee", staff: "u.name", status: "v.status" };

export default async function VisasPage({ searchParams }: PageProps<"/visas">) {
  const user = await requirePermission("visas.view");
  const sp = await searchParams;
  const view = VIEWS.find(([v]) => v === first(sp.view))?.[0] ?? "open";
  const status = VISA_STATUSES.find((s) => s === first(sp.status)) ?? null;
  const q = first(sp.q) ?? null;
  const s = parseSort(first(sp.sort), first(sp.dir), SORTS, "v.updated_at DESC");
  const page = pageFrom(sp.page);
  const today = todayISO();
  const [counts, rows] = await Promise.all([
    queryOne<Record<(typeof VIEWS)[number][0], number>>(
      `SELECT count(*) FILTER (WHERE v.status IN ('documents_pending','submitted'))::int AS open,
              count(*) FILTER (WHERE v.status = 'documents_pending')::int AS pending,
              count(*) FILTER (WHERE v.status = 'submitted')::int AS submitted,
              count(*) FILTER (WHERE v.status = 'approved' AND v.valid_until BETWEEN $1::date AND $1::date + 30)::int AS expiring,
              count(*) FILTER (WHERE v.status = 'approved')::int AS approved,
              count(*)::int AS all
         FROM crm.visas v JOIN crm.customers c ON c.id = v.customer_id
        WHERE ($2::text IS NULL OR v.status = $2)
          AND ($3::text IS NULL OR v.traveller ILIKE '%' || $3 || '%' OR c.name ILIKE '%' || $3 || '%' OR c.phone ILIKE '%' || $3 || '%' OR v.country ILIKE '%' || $3 || '%')`,
      [today, status, q]),
    query<{ id: string; customer_id: string; name: string; traveller: string; country: string; visa_type: string; status: string; applied_on: string | null; valid_until: string | null; fee: string | null; booking_id: string | null; staff: string | null }>(
      `SELECT v.id, v.customer_id, c.name, v.traveller, v.country, v.visa_type, v.status, v.applied_on::text, v.valid_until::text, v.fee, v.booking_id, u.name AS staff
         FROM crm.visas v JOIN crm.customers c ON c.id = v.customer_id LEFT JOIN auth.users u ON u.id = v.assigned_to
        WHERE CASE $1
                WHEN 'open' THEN v.status IN ('documents_pending','submitted')
                WHEN 'pending' THEN v.status = 'documents_pending'
                WHEN 'submitted' THEN v.status = 'submitted'
                WHEN 'expiring' THEN v.status = 'approved' AND v.valid_until BETWEEN $2::date AND $2::date + 30
                WHEN 'approved' THEN v.status = 'approved'
                ELSE true END
          AND ($3::text IS NULL OR v.status = $3)
          AND ($4::text IS NULL OR v.traveller ILIKE '%' || $4 || '%' OR c.name ILIKE '%' || $4 || '%' OR c.phone ILIKE '%' || $4 || '%' OR v.country ILIKE '%' || $4 || '%')
        ORDER BY ${view === "expiring" && !s.sort ? "v.valid_until, " : ""}${s.orderBy}
        LIMIT $5 OFFSET $6`,
      [view, today, status, q, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]),
  ]);
  const params = { view, status: status ?? undefined, q: q ?? undefined, sort: s.sort || undefined, dir: s.sort ? s.dir : undefined };
  return (
    <>
      <PageHeader title="Visas" subtitle="Visa applications, documents and expiry for every traveller"
        action={can(user, "visas.edit") ? <Link href="/visas/new" className="btn">+ New visa</Link> : undefined} />
      <StatusCards param="view" active={view} params={params}
        items={VIEWS.map(([v, t]) => ({ value: v, label: t, count: counts?.[v] ?? 0 }))} />
      <FilterBar keep={{ view, sort: params.sort, dir: params.dir }} active={!!(status || q)}>
        <FilterField label="Search" htmlFor="q"><input id="q" name="q" defaultValue={q ?? ""} placeholder="Traveller, phone, country…" className="input w-64" /></FilterField>
        <FilterField label="Status" htmlFor="status"><select id="status" name="status" defaultValue={status ?? ""} className="input w-44">
          <option value="">Any status</option>
          {VISA_STATUSES.map((v) => <option key={v} value={v}>{label(v)}</option>)}
        </select></FilterField>
      </FilterBar>
      <Card>
        {rows.length === 0 ? <Empty>No visas here.</Empty> : (
          <table className="w-full">
            <thead><tr>
              <SortTh label="Traveller" col="traveller" state={s} params={params} /><SortTh label="Country" col="country" state={s} params={params} />
              <SortTh label="Type" col="type" state={s} params={params} /><SortTh label="Applied" col="applied" state={s} params={params} />
              <SortTh label="Valid until" col="valid" state={s} params={params} /><SortTh label="Fee" col="fee" state={s} params={params} />
              <SortTh label="Handled by" col="staff" state={s} params={params} /><SortTh label="Status" col="status" state={s} params={params} />
            </tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((v) => (
              <tr key={v.id} className="row-link hover:bg-neutral-50">
                <td className="td"><Link href={`/visas/${v.id}`} className="row-main font-semibold hover:underline">{v.traveller}</Link>
                  <div className="text-xs text-neutral-500">{v.name}{v.booking_id ? ` · booking #${v.booking_id}` : ""}</div></td>
                <td className="td">{v.country}</td><td className="td">{label(v.visa_type)}</td><td className="td">{date(v.applied_on)}</td>
                <td className={`td ${v.status === "approved" && v.valid_until && v.valid_until <= today ? "font-bold" : ""}`}>{date(v.valid_until)}</td>
                <td className="td">{v.fee ? money(v.fee) : "-"}</td><td className="td">{v.staff ?? "-"}</td><td className="td"><Badge value={v.status} /></td>
              </tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={params} />
    </>
  );
}
