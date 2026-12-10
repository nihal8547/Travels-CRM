import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { date, money, label, todayISO } from "@/lib/format";
import { METHODS } from "@/lib/services/enquiries";
import { Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";
import { FilterBar, FilterField, SortTh, StatusCards, isoDate, parseSort } from "@/components/list-tools";

const KINDS = [["", "All entries"], ["payment", "Payments"], ["refund", "Refunds"], ["voided", "Voided"]] as const;
const SORTS = { date: "p.paid_at", customer: "coalesce(b.traveller_name, c.name)", booking: "p.booking_id", method: "p.method", reference: "p.reference", staff: "u.name", amount: "p.amount" };

export default async function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  await requirePermission("payments.view");
  const sp = await searchParams;
  const today = todayISO();
  const from = isoDate(first(sp.from)) ?? today.slice(0, 8) + "01";
  const to = isoDate(first(sp.to)) ?? today;
  const kind = KINDS.find(([v]) => v && v === first(sp.kind))?.[0] ?? "";
  const method = METHODS.find((m) => m === first(sp.method));
  const q = first(sp.q);
  const s = parseSort(first(sp.sort), first(sp.dir), SORTS, "p.paid_at DESC, p.id DESC");
  const page = pageFrom(sp.page);

  const base = `FROM finance.payments p JOIN ops.bookings b ON b.id = p.booking_id JOIN crm.customers c ON c.id = b.customer_id
         LEFT JOIN auth.users u ON u.id = p.received_by
        WHERE p.paid_at::date BETWEEN $1 AND $2 AND ($3::text IS NULL OR p.method = $3)
          AND ($4::text IS NULL OR c.name ILIKE '%' || $4 || '%' OR b.traveller_name ILIKE '%' || $4 || '%' OR c.phone ILIKE '%' || $4 || '%' OR p.reference ILIKE '%' || $4 || '%' OR b.id::text = ltrim($4, '#'))`;
  const args = [from, to, method ?? null, q ?? null];
  const [sum, rows] = await Promise.all([
    queryOne<{ all_n: number; net: string; payment_n: number; payment_sum: string; refund_n: number; refund_sum: string; voided_n: number }>(
      `SELECT count(*)::int AS all_n,
              coalesce(sum(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END) FILTER (WHERE p.voided_at IS NULL), 0) AS net,
              count(*) FILTER (WHERE p.kind = 'payment' AND p.voided_at IS NULL)::int AS payment_n,
              coalesce(sum(p.amount) FILTER (WHERE p.kind = 'payment' AND p.voided_at IS NULL), 0) AS payment_sum,
              count(*) FILTER (WHERE p.kind = 'refund' AND p.voided_at IS NULL)::int AS refund_n,
              coalesce(sum(p.amount) FILTER (WHERE p.kind = 'refund' AND p.voided_at IS NULL), 0) AS refund_sum,
              count(*) FILTER (WHERE p.voided_at IS NOT NULL)::int AS voided_n
         ${base}`, args),
    query<{ id: string; booking_id: string; name: string; destination: string; amount: string; method: string; reference: string | null; paid_at: string; staff: string | null; kind: string; voided_at: string | null }>(
      `SELECT p.id, p.booking_id, coalesce(b.traveller_name, c.name) AS name, b.destination, p.amount, p.method, p.reference, p.paid_at::text, u.name AS staff, p.kind, p.voided_at::text
         ${base}
          AND CASE $5 WHEN 'payment' THEN p.kind = 'payment' AND p.voided_at IS NULL
                      WHEN 'refund' THEN p.kind = 'refund' AND p.voided_at IS NULL
                      WHEN 'voided' THEN p.voided_at IS NOT NULL ELSE true END
        ORDER BY ${s.orderBy} LIMIT $6 OFFSET $7`,
      [...args, kind, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]),
  ]);
  const params = { from, to, method, q, kind: kind || undefined, sort: s.sort || undefined, dir: s.sort ? s.dir : undefined };
  const cards = [
    { value: "", label: "All entries", count: sum?.all_n ?? 0, note: `${money(sum?.net)} received after refunds` },
    { value: "payment", label: "Payments", count: sum?.payment_n ?? 0, note: money(sum?.payment_sum) },
    { value: "refund", label: "Refunds", count: sum?.refund_n ?? 0, note: money(sum?.refund_sum) },
    { value: "voided", label: "Voided", count: sum?.voided_n ?? 0, note: "Not counted" },
  ];
  return (
    <>
      <PageHeader sub title="Payments" subtitle="Payments and refunds received. Voided entries are struck through and not counted." />
      <StatusCards param="kind" active={kind} params={params} items={cards} />
      <FilterBar keep={{ kind: params.kind, sort: params.sort, dir: params.dir }} active={!!(method || q || first(sp.from) || first(sp.to))}>
        <FilterField label="Search" htmlFor="q"><input id="q" name="q" defaultValue={q} placeholder="Customer, phone, reference, #" className="input w-60" /></FilterField>
        <FilterField label="Method" htmlFor="method"><select id="method" name="method" defaultValue={method ?? ""} className="input w-36"><option value="">Any</option>{METHODS.map((m) => <option key={m} value={m}>{label(m)}</option>)}</select></FilterField>
        <FilterField label="From" htmlFor="from"><input id="from" name="from" type="date" defaultValue={from} className="input" /></FilterField>
        <FilterField label="To" htmlFor="to"><input id="to" name="to" type="date" defaultValue={to} className="input" /></FilterField>
      </FilterBar>
      <Card>
        {rows.length === 0 ? <Empty>No payments here for this period.</Empty> : (
          <table className="w-full">
            <thead><tr>
              <SortTh label="Date" col="date" state={s} params={params} /><SortTh label="Customer" col="customer" state={s} params={params} />
              <SortTh label="Booking" col="booking" state={s} params={params} /><SortTh label="Method" col="method" state={s} params={params} />
              <SortTh label="Reference" col="reference" state={s} params={params} /><SortTh label="Received by" col="staff" state={s} params={params} />
              <SortTh label="Amount" col="amount" state={s} params={params} className="text-right" />
            </tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((p) => (
              <tr key={p.id} className={`row-link hover:bg-neutral-50 ${p.voided_at ? "text-neutral-400 line-through" : ""}`}>
                <td className="td">{date(p.paid_at)}</td><td className="td font-medium">{p.name}</td>
                <td className="td"><Link href={`/bookings/${p.booking_id}`} className="row-main hover:underline">#{p.booking_id} · {p.destination}</Link></td>
                <td className="td">{label(p.method)}</td><td className="td">{p.reference ?? "-"}</td><td className="td">{p.staff ?? "-"}</td>
                <td className="td text-right font-semibold">{p.kind === "refund" ? `Refund − ${money(p.amount)}` : money(p.amount)}</td>
              </tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={params} />
    </>
  );
}
