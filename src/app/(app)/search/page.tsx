import Link from "next/link";
import { requireUser, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, money } from "@/lib/format";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { first } from "@/components/pager";

type Hit = { id: string; title: string; sub: string; status?: string; href: string };

// One search box for everything: customers, leads, trips (by #, INV-, name, phone,
// destination), payments (by reference) and visas. Only shows what the user may see.
export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const user = await requireUser();
  const q = (first((await searchParams).q) ?? "").trim().slice(0, 100);
  const idMatch = /^(?:#|inv-?|trip\s*#?)?0*(\d{1,9})$/i.exec(q);
  const id = idMatch ? Number(idMatch[1]) : null;
  const digits = q.replace(/[^\d]/g, "");
  const phone = digits.length >= 4 ? digits : null; // match phones typed with spaces or +
  const args = [q, phone, id];
  const args2 = [q, phone];
  const text = `($1 <> '')`;
  const nameOrPhone = (name: string, ph: string) =>
    `(${name} ILIKE '%' || $1 || '%' OR ($2::text IS NOT NULL AND regexp_replace(${ph}, '\\D', '', 'g') LIKE '%' || $2 || '%'))`;

  const none = Promise.resolve([] as Hit[]);
  const [customers, leads, trips, payments, visas] = q.length < 2 && id === null ? [[], [], [], [], []] : await Promise.all([
    can(user, "customers.view") ? query<Hit>(
      `SELECT c.id, c.name AS title, concat_ws(' · ', c.phone, c.email, nullif(c.passport_no, '')) AS sub, '/customers/' || c.id AS href
         FROM crm.customers c
        WHERE ${text} AND (${nameOrPhone("c.name", "c.phone")} OR c.email ILIKE '%' || $1 || '%' OR c.passport_no ILIKE $1)
        ORDER BY c.name LIMIT 8`, args2) : none,
    can(user, "enquiries.view") ? query<Hit>(
      `SELECT e.id, coalesce(e.traveller_name, c.name) || ' · ' || e.destination AS title,
              concat_ws(' · ', 'Lead #' || e.id, c.phone, to_char(e.travel_date, 'DD Mon YYYY')) AS sub, e.status, '/enquiries/' || e.id AS href
         FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id
        WHERE e.id = $3 OR (${text} AND (${nameOrPhone("c.name", "c.phone")} OR e.traveller_name ILIKE '%' || $1 || '%' OR e.destination ILIKE '%' || $1 || '%'))
        ORDER BY (e.id = $3) DESC NULLS LAST, e.created_at DESC LIMIT 8`, args) : none,
    can(user, "bookings.view") ? query<Hit>(
      `SELECT b.id, 'Trip #' || b.id || ' · ' || b.destination AS title,
              concat_ws(' · ', coalesce(b.traveller_name, c.name), c.phone, to_char(b.start_date, 'DD Mon YYYY'), 'INV-' || lpad(b.id::text, 5, '0')) AS sub,
              b.status, '/bookings/' || b.id AS href
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id
        WHERE b.id = $3 OR (${text} AND (${nameOrPhone("c.name", "c.phone")} OR b.traveller_name ILIKE '%' || $1 || '%' OR b.destination ILIKE '%' || $1 || '%'))
        ORDER BY (b.id = $3) DESC NULLS LAST, b.start_date DESC LIMIT 8`, args) : none,
    can(user, "payments.view") ? query<{ id: string; title: string; sub: string; href: string; amount: string; paid_at: string }>(
      `SELECT p.id, coalesce(b.traveller_name, c.name) || ' · ' || p.reference AS title, p.amount, p.paid_at::text,
              'Trip #' || b.id AS sub, '/bookings/' || b.id AS href
         FROM finance.payments p JOIN ops.bookings b ON b.id = p.booking_id JOIN crm.customers c ON c.id = b.customer_id
        WHERE ${text} AND p.reference ILIKE '%' || $1 || '%'
        ORDER BY p.paid_at DESC LIMIT 8`, [q])
      .then((r) => r.map((p) => ({ ...p, sub: `${money(p.amount)} · ${date(p.paid_at)} · ${p.sub}` }))) : none,
    can(user, "visas.view") ? query<Hit>(
      `SELECT v.id, v.traveller || ' · ' || v.country AS title, concat_ws(' · ', 'Visa', v.visa_no, c.phone) AS sub, v.status, '/visas/' || v.id AS href
         FROM crm.visas v JOIN crm.customers c ON c.id = v.customer_id
        WHERE ${text} AND (v.traveller ILIKE '%' || $1 || '%' OR v.visa_no ILIKE $1 OR ${nameOrPhone("c.name", "c.phone")})
        ORDER BY v.updated_at DESC LIMIT 8`, args2) : none,
  ]);
  const groups: [string, Hit[]][] = [["Trips", trips], ["Leads", leads], ["Customers", customers], ["Payments", payments], ["Visas", visas]];
  const total = groups.reduce((n, [, h]) => n + h.length, 0);

  return (
    <>
      <PageHeader title="Search" subtitle="Name, phone, email, passport no., trip # or invoice no. (INV-00012), destination, payment reference" />
      <form className="mb-5 flex gap-2" role="search">
        <input name="q" type="search" defaultValue={q} autoFocus aria-label="Search" placeholder="Type at least 2 letters or a number…" className="input max-w-xl" />
        <button className="btn">Search</button>
      </form>
      {q && total === 0 && <Card><Empty>Nothing found for “{q}”.</Empty></Card>}
      <div className="grid gap-4 xl:grid-cols-2">
        {groups.filter(([, h]) => h.length).map(([title, hits]) => (
          <Card key={title} title={`${title} (${hits.length}${hits.length === 8 ? "+" : ""})`}>
            <ul>
              {hits.map((h) => (
                <li key={h.id} className="border-t border-neutral-100 first:border-0">
                  <Link href={h.href} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-neutral-50">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{h.title}</span>
                      <span className="block truncate text-xs text-neutral-500">{h.sub}</span>
                    </span>
                    {h.status && <Badge value={h.status} />}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
