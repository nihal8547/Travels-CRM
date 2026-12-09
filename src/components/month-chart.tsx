import type { MonthRow } from "@/lib/finance";

// Bar chart drawn on the server as SVG (no chart library, nothing sent to the browser).
// Each month: sales (black) next to all costs (grey: vendor + office), and net profit
// as a dot on its own scale line underneath.
const W = 720, H = 220, PAD_L = 56, PAD_B = 28, PAD_T = 12;

function short(v: number) {
  const a = Math.abs(v);
  const s = a >= 1_000_000 ? `${(a / 1_000_000).toFixed(1)}M` : a >= 1000 ? `${Math.round(a / 1000)}k` : `${Math.round(a)}`;
  return v < 0 ? `-${s}` : s;
}

export function MonthChart({ rows }: { rows: MonthRow[] }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.sales + r.kept, r.costs + r.office)));
  const minNet = Math.min(0, ...rows.map((r) => r.net));
  const top = Math.max(max, ...rows.map((r) => r.net));
  const range = top - minNet || 1;
  const plotH = H - PAD_T - PAD_B;
  const y = (v: number) => PAD_T + plotH * (1 - (v - minNet) / range);
  const slot = (W - PAD_L) / Math.max(rows.length, 1);
  const bw = Math.min(18, slot / 3);
  const ticks = [minNet, 0, top / 2, top].filter((v, i, a) => a.indexOf(v) === i);
  const netPath = rows.map((r, i) => `${i ? "L" : "M"}${PAD_L + slot * i + slot / 2},${y(r.net)}`).join(" ");
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Sales, costs and net profit by month">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={W} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#0a0a0a" : "#e5e5e5"} strokeWidth={t === 0 ? 1 : 0.7} />
            <text x={PAD_L - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="#737373">{short(t)}</text>
          </g>))}
        {rows.map((r, i) => {
          const cx = PAD_L + slot * i + slot / 2;
          const costs = r.costs + r.office;
          return (
            <g key={r.month}>
              <rect x={cx - bw - 1} y={y(r.sales + r.kept)} width={bw} height={Math.max(0, y(0) - y(r.sales + r.kept))} fill="#0a0a0a"><title>{`${r.month} sales ${(r.sales + r.kept).toLocaleString("en-US")}`}</title></rect>
              <rect x={cx + 1} y={y(costs)} width={bw} height={Math.max(0, y(0) - y(costs))} fill="#bdbdbd"><title>{`${r.month} costs ${costs.toLocaleString("en-US")}`}</title></rect>
              <text x={cx} y={H - 10} textAnchor="middle" fontSize="10" fill="#525252">
                {new Date(`${r.month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short" })}
              </text>
            </g>);
        })}
        <path d={netPath} fill="none" stroke="#0a0a0a" strokeWidth="1.5" strokeDasharray="4 3" />
        {rows.map((r, i) => (
          <circle key={r.month} cx={PAD_L + slot * i + slot / 2} cy={y(r.net)} r="3.5" fill={r.net < 0 ? "#fff" : "#0a0a0a"} stroke="#0a0a0a" strokeWidth="1.5">
            <title>{`${r.month} net profit ${r.net.toLocaleString("en-US")}`}</title>
          </circle>))}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-4 text-xs text-neutral-600">
        <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 bg-neutral-950" /> Sales (trips starting that month)</span>
        <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 bg-neutral-300" /> All costs (vendor + office)</span>
        <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-full bg-neutral-950" /> Net profit (white dot = loss)</span>
      </figcaption>
    </figure>
  );
}
