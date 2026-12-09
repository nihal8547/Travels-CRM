import { todayISO } from "@/lib/format";

// Quick ranges in the business time zone: this month, last month, this year, last year.
function quickRanges() {
  const t = todayISO();
  const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return [
    ["This month", iso(new Date(Date.UTC(y, m - 1, 1))), iso(new Date(Date.UTC(y, m, 0)))],
    ["Last month", iso(new Date(Date.UTC(y, m - 2, 1))), iso(new Date(Date.UTC(y, m - 1, 0)))],
    ["This year", `${y}-01-01`, `${y}-12-31`],
    ["Last year", `${y - 1}-01-01`, `${y - 1}-12-31`],
  ] as const;
}

// Date range filter (plain GET form, no JavaScript).
export function RangeForm({ from, to, extra }: { from: string; to: string; extra?: React.ReactNode }) {
  return (
    <div>
      <form className="flex flex-wrap items-end gap-2">
        <div><label className="lbl" htmlFor="from">From</label><input id="from" name="from" type="date" defaultValue={from} className="input" /></div>
        <div><label className="lbl" htmlFor="to">To</label><input id="to" name="to" type="date" defaultValue={to} className="input" /></div>
        {extra}
        <button className="btn-outline">Show</button>
      </form>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {quickRanges().map(([name, f, t]) => (
          <a key={name} href={`?from=${f}&to=${t}`} className={`rounded-full border px-2.5 py-1 ${f === from && t === to ? "border-neutral-950 bg-neutral-950 text-white" : "border-neutral-300 hover:bg-neutral-100"}`}>{name}</a>))}
      </div>
    </div>
  );
}
