import Link from "next/link";

export const PAGE_SIZE = 25;

export function pageFrom(v: string | string[] | undefined) {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isSafeInteger(n) && n > 0 ? n : 1;
}

export function Pager({ page, hasNext, params }: { page: number; hasNext: boolean; params: Record<string, string | undefined> }) {
  const href = (p: number) => "?" + new URLSearchParams({ ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) as Record<string, string>, page: String(p) }).toString();
  if (page === 1 && !hasNext) return null;
  return (
    <div className="mt-4 flex items-center justify-end gap-2 text-sm">
      {page > 1 && <Link href={href(page - 1)} className="btn-outline">← Previous</Link>}
      <span className="px-2 text-neutral-500">Page {page}</span>
      {hasNext && <Link href={href(page + 1)} className="btn-outline">Next →</Link>}
    </div>
  );
}

export function first(v: string | string[] | undefined) {
  const s = Array.isArray(v) ? v[0] : v;
  return s?.trim().slice(0, 100) || undefined;
}
