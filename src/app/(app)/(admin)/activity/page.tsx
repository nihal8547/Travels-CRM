import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { getStaff } from "@/lib/lookups";
import { label } from "@/lib/format";
import { isRealDate } from "@/lib/forms";
import { Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";

const ENTITIES = ["enquiry", "customer", "booking", "operation", "quotation", "visa", "document", "expense", "office_expense", "commission", "package", "vendor", "user", "role", "template", "api_key", "webhook", "settings", "backup", "export"] as const;
const LINKS: Record<string, string> = { enquiry: "/enquiries/", customer: "/customers/", booking: "/bookings/", visa: "/visas/", expense: "/bookings/" };

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  await requirePermission("audit.view");
  const sp = await searchParams;
  const who = first(sp.user);
  const userId = who && /^\d{1,15}$/.test(who) ? who : null;
  const entity = ENTITIES.find((e) => e === first(sp.entity)) ?? null;
  const day = first(sp.date);
  const onDate = day && isRealDate(day) ? day : null;
  const q = first(sp.q) ?? null;
  const page = pageFrom(sp.page);
  const tz = process.env.APP_TIMEZONE ?? "Asia/Qatar";
  const [rows, staff] = await Promise.all([
    query<{ id: string; at: string; actor: string; action: string; entity: string; entity_id: string | null; summary: string }>(
      `SELECT id, to_char(at AT TIME ZONE $1, 'DD Mon YYYY HH24:MI') AS at, actor, action, entity, entity_id, summary
         FROM audit.log
        WHERE ($2::bigint IS NULL OR user_id = $2) AND ($3::text IS NULL OR entity = $3)
          AND ($4::date IS NULL OR (at AT TIME ZONE $1)::date = $4::date)
          AND ($5::text IS NULL OR summary ILIKE '%' || $5 || '%' OR actor ILIKE '%' || $5 || '%')
        ORDER BY at DESC, id DESC LIMIT $6 OFFSET $7`,
      [tz, userId, entity, onDate, q, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]),
    getStaff(),
  ]);
  return (
    <>
      <PageHeader sub title="Activity Log" subtitle="Who changed what, and when. Entries can't be edited or deleted from the app." />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <div><label className="lbl" htmlFor="user">Staff</label>
          <select id="user" name="user" defaultValue={userId ?? ""} className="input w-44"><option value="">Everyone</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label className="lbl" htmlFor="entity">Area</label>
          <select id="entity" name="entity" defaultValue={entity ?? ""} className="input w-40"><option value="">All</option>{ENTITIES.map((e) => <option key={e} value={e}>{label(e)}</option>)}</select></div>
        <div><label className="lbl" htmlFor="date">Date</label><input id="date" name="date" type="date" defaultValue={onDate ?? ""} className="input" /></div>
        <div><label className="lbl" htmlFor="q">Search</label><input id="q" name="q" defaultValue={q ?? ""} placeholder="Text…" className="input w-56" /></div>
        <button className="btn-outline">Filter</button>
      </form>
      <Card>
        {rows.length === 0 ? <Empty>No activity found.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th w-40">When</th><th className="th w-40">Who</th><th className="th w-28">Area</th><th className="th">What happened</th></tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((r) => (
              <tr key={r.id} className={r.entity_id && LINKS[r.entity] ? "row-link hover:bg-neutral-50" : ""}>
                <td className="td whitespace-nowrap text-neutral-500">{r.at}</td>
                <td className="td font-medium">{r.actor}</td>
                <td className="td">{label(r.entity)}</td>
                <td className="td">{r.entity_id && LINKS[r.entity] ? <Link href={LINKS[r.entity] + r.entity_id} className="row-main hover:underline">{r.summary}</Link> : r.summary}</td>
              </tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{ user: userId ?? undefined, entity: entity ?? undefined, date: onDate ?? undefined, q: q ?? undefined }} />
    </>
  );
}
