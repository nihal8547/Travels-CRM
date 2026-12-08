// Date range filter (plain GET form, no JavaScript).
export function RangeForm({ from, to, extra }: { from: string; to: string; extra?: React.ReactNode }) {
  return (
    <form className="flex flex-wrap items-end gap-2">
      <div><label className="lbl" htmlFor="from">From</label><input id="from" name="from" type="date" defaultValue={from} className="input" /></div>
      <div><label className="lbl" htmlFor="to">To</label><input id="to" name="to" type="date" defaultValue={to} className="input" /></div>
      {extra}
      <button className="btn-outline">Show</button>
    </form>
  );
}
