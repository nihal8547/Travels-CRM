import "server-only";
import { query, queryOne } from "./db";
import { money } from "./format";

// One place for the money numbers, used by Accounts, Reports, the dashboard and the PDF report,
// so every page shows the same figures. Definitions (also shown to staff as tips):
//   Sales            = price of trips that START in the period (cancelled trips left out)
//   Kept from cancellations = money kept from cancelled trips (paid minus refunded)
//   Vendor costs     = hotel, flight, transport... costs of those trips (cancelled ones too: money lost)
//   Gross profit     = sales + kept - vendor costs
//   Office expenses  = rent, salaries, bills... dated in the period
//   Net profit       = gross profit - office expenses
//   Money received   = payments taken in the period, minus refunds given back
//   Net cash         = money received - vendor bills paid - office bills paid

export type Summary = {
  sales: number; kept: number; costs: number; gross: number; office: number; net: number;
  trips: number; cancelled: number; missing_costs: number; missing_sales: number;
  received: number; refunds: number; vendor_paid: number; office_paid: number; cash: number;
};

const n = (v: unknown) => Number(v ?? 0);

export async function periodSummary(from: string, to: string): Promise<Summary> {
  const r = await queryOne<Record<string, string>>(
    `SELECT
       (SELECT coalesce(sum(sale) FILTER (WHERE status <> 'cancelled'),0) FROM ops.booking_money WHERE start_date BETWEEN $1 AND $2) AS sales,
       (SELECT coalesce(sum(sale) FILTER (WHERE status = 'cancelled'),0) FROM ops.booking_money WHERE start_date BETWEEN $1 AND $2) AS kept,
       (SELECT coalesce(sum(cost),0) FROM ops.booking_money WHERE start_date BETWEEN $1 AND $2) AS costs,
       (SELECT count(*) FILTER (WHERE status <> 'cancelled') FROM ops.booking_money WHERE start_date BETWEEN $1 AND $2) AS trips,
       (SELECT count(*) FILTER (WHERE status = 'cancelled') FROM ops.booking_money WHERE start_date BETWEEN $1 AND $2) AS cancelled,
       (SELECT count(*) FROM ops.booking_money WHERE status <> 'cancelled' AND cost_items = 0 AND start_date BETWEEN $1 AND $2) AS missing_costs,
       (SELECT coalesce(sum(sale),0) FROM ops.booking_money WHERE status <> 'cancelled' AND cost_items = 0 AND start_date BETWEEN $1 AND $2) AS missing_sales,
       (SELECT coalesce(sum(amount),0) FROM finance.office_expenses WHERE spent_on BETWEEN $1 AND $2) AS office,
       (SELECT coalesce(sum(amount) FILTER (WHERE kind = 'payment'),0) FROM finance.money WHERE paid_at::date BETWEEN $1 AND $2) AS received,
       (SELECT coalesce(-sum(amount) FILTER (WHERE kind = 'refund'),0) FROM finance.money WHERE paid_at::date BETWEEN $1 AND $2) AS refunds,
       (SELECT coalesce(sum(amount),0) FROM finance.expenses WHERE paid AND paid_on BETWEEN $1 AND $2) AS vendor_paid,
       (SELECT coalesce(sum(amount),0) FROM finance.office_expenses WHERE paid AND paid_on BETWEEN $1 AND $2) AS office_paid`,
    [from, to]);
  const s = {
    sales: n(r?.sales), kept: n(r?.kept), costs: n(r?.costs), office: n(r?.office), trips: n(r?.trips), cancelled: n(r?.cancelled),
    missing_costs: n(r?.missing_costs), missing_sales: n(r?.missing_sales),
    received: n(r?.received), refunds: n(r?.refunds), vendor_paid: n(r?.vendor_paid), office_paid: n(r?.office_paid),
  };
  const gross = s.sales + s.kept - s.costs;
  return { ...s, gross, net: gross - s.office, cash: s.received - s.refunds - s.vendor_paid - s.office_paid };
}

export type MonthRow = { month: string; sales: number; kept: number; costs: number; office: number; net: number; received: number; paid_out: number };

// Month by month, from the month of `from` to the month of `to` (at most 36 months).
export async function monthly(from: string, to: string): Promise<MonthRow[]> {
  const rows = await query<Record<string, string>>(
    `WITH m AS (SELECT generate_series(date_trunc('month', $1::date), date_trunc('month', $2::date), interval '1 month')::date AS s),
          r AS (SELECT s, (s + interval '1 month - 1 day')::date AS e FROM m)
     SELECT to_char(r.s, 'YYYY-MM') AS month,
            (SELECT coalesce(sum(sale) FILTER (WHERE status <> 'cancelled'),0) FROM ops.booking_money WHERE start_date BETWEEN r.s AND r.e) AS sales,
            (SELECT coalesce(sum(sale) FILTER (WHERE status = 'cancelled'),0) FROM ops.booking_money WHERE start_date BETWEEN r.s AND r.e) AS kept,
            (SELECT coalesce(sum(cost),0) FROM ops.booking_money WHERE start_date BETWEEN r.s AND r.e) AS costs,
            (SELECT coalesce(sum(amount),0) FROM finance.office_expenses WHERE spent_on BETWEEN r.s AND r.e) AS office,
            (SELECT coalesce(sum(amount),0) FROM finance.money WHERE paid_at::date BETWEEN r.s AND r.e) AS received,
            (SELECT coalesce(sum(amount),0) FROM finance.expenses WHERE paid AND paid_on BETWEEN r.s AND r.e)
          + (SELECT coalesce(sum(amount),0) FROM finance.office_expenses WHERE paid AND paid_on BETWEEN r.s AND r.e) AS paid_out
       FROM r ORDER BY r.s LIMIT 36`, [from, to]);
  return rows.map((r) => ({ month: r.month, sales: n(r.sales), kept: n(r.kept), costs: n(r.costs), office: n(r.office), net: n(r.sales) + n(r.kept) - n(r.costs) - n(r.office), received: n(r.received), paid_out: n(r.paid_out) }));
}

// The period just before [from, to]: the previous calendar month when the range is one whole
// month, otherwise the same number of days just before.
export function previousPeriod(from: string, to: string) {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const f = d(from), t = d(to);
  const lastOfMonth = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0));
  if (f.getUTCDate() === 1 && iso(t) === iso(lastOfMonth)) {
    return { from: iso(new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() - 1, 1))), to: iso(new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), 0))), label: "last month" };
  }
  const days = Math.round((t.getTime() - f.getTime()) / 86_400_000) + 1;
  const pf = new Date(f.getTime() - days * 86_400_000), pt = new Date(f.getTime() - 86_400_000);
  return { from: iso(pf), to: iso(pt), label: `previous ${days} days` };
}

// "+12% vs last month" style text. Null when there is nothing to compare.
export function change(now: number, before: number, label: string) {
  if (before === 0) return now === 0 ? null : `new vs ${label}`;
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  // A huge % (e.g. +1692%) says nothing useful: show last period's amount instead.
  if (Math.abs(pct) > 300 || before < 0) return `${label}: ${money(before)}`;
  return `${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs ${label}`;
}

// Twelve months ending with the month of `date`.
export function lastTwelveMonths(date: string) {
  const y = Number(date.slice(0, 4)), m = Number(date.slice(5, 7));
  const start = new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10);
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { from: start, to: end };
}
