import Link from "next/link";
import type { ReactNode } from "react";

// Shared building blocks for every list page: status cards, sortable columns
// and a filter bar. All state lives in the URL, so links, refresh and the Back
// button keep the same view.

export type Params = Record<string, string | undefined>;

/** Builds "?a=1&b=2" from the current params plus changes. Empty values are dropped; page resets to 1. */
export function qs(params: Params, patch: Params = {}) {
  const merged: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...params, ...patch })) if (v && k !== "page") merged[k] = v;
  const s = new URLSearchParams(merged).toString();
  return s ? `?${s}` : "?";
}

export type StatusItem = { value: string; label: string; count: number | string; note?: string };

/** Clickable summary cards. Clicking one filters the list by that value; "" means all. */
export function StatusCards({ items, param, active, params }: { items: StatusItem[]; param: string; active: string; params: Params }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map((it) => {
        const on = active === it.value;
        return (
          <Link key={it.value || "all"} href={qs(params, { [param]: it.value || undefined })} aria-current={on ? "true" : undefined}
            className={`rounded-xl border bg-white px-4 py-3 transition-colors ${on ? "border-neutral-950 ring-1 ring-neutral-950" : "border-neutral-200 hover:border-neutral-950"}`}>
            <p className="text-xs font-medium text-neutral-500">{it.label}</p>
            <p className="mt-1 text-2xl font-bold tracking-tight">{it.count}</p>
            {it.note && <p className="text-[11px] text-neutral-500">{it.note}</p>}
          </Link>
        );
      })}
    </div>
  );
}

export type SortState = { sort: string; dir: "asc" | "desc"; orderBy: string };

/**
 * Reads ?sort=&dir= safely. `cols` maps a sort key to a fixed SQL expression,
 * so user input never reaches the SQL text. With no (valid) sort chosen, the
 * page's own default order `def` is used.
 */
export function parseSort(sort: string | undefined, dir: string | undefined, cols: Record<string, string>, def: string): SortState {
  if (!sort || !Object.prototype.hasOwnProperty.call(cols, sort)) return { sort: "", dir: "asc", orderBy: def };
  const d = dir === "desc" ? "desc" : "asc";
  return { sort, dir: d, orderBy: `${cols[sort]} ${d.toUpperCase()} NULLS LAST, ${def}` };
}

/** A table header that sorts the list by its column. Click again to flip the order. */
export function SortTh({ label, col, state, params, className = "" }: { label: string; col: string; state: { sort: string; dir: string }; params: Params; className?: string }) {
  const on = state.sort === col;
  const next = on ? (state.dir === "asc" ? "desc" : "asc") : "asc";
  return (
    <th className={`th ${className}`} aria-sort={on ? (state.dir === "asc" ? "ascending" : "descending") : undefined}>
      <Link href={qs(params, { sort: col, dir: next })} className={`inline-flex items-center gap-1 hover:text-neutral-950 ${on ? "text-neutral-950" : ""}`}>
        {label}<span aria-hidden className={on ? "" : "text-neutral-300"}>{on ? (state.dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </Link>
    </th>
  );
}

/**
 * Filter form. `keep` values stay as hidden fields (for example the status card
 * and the sort). "Clear" removes every filter but keeps `keep`.
 */
export function FilterBar({ children, keep, active }: { children: ReactNode; keep: Params; active: boolean }) {
  return (
    <form className="mb-4 flex flex-wrap items-end gap-2">
      {Object.entries(keep).map(([k, v]) => v ? <input key={k} type="hidden" name={k} value={v} /> : null)}
      {children}
      <button className="btn-outline">Apply</button>
      {active && <Link href={qs(keep)} className="px-2 py-2 text-sm text-neutral-500 hover:text-neutral-950 hover:underline">Clear filters</Link>}
    </form>
  );
}

/** One labelled field inside a FilterBar. */
export function FilterField({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return <div><label className="lbl" htmlFor={htmlFor}>{label}</label>{children}</div>;
}

export const isoDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
