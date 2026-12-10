// A progress line: done steps are filled, the current one is outlined.
export function Stepper({ steps, current, stopped }: { steps: string[]; current: number; stopped?: string }) {
  return (
    <ol className="mb-5 flex flex-wrap items-center gap-y-2 text-xs font-semibold sm:text-[13px]" aria-label="Progress">
      {steps.map((s, i) => {
        const done = i < current, now = i === current && !stopped;
        return (
          <li key={s} className="flex items-center" aria-current={now ? "step" : undefined}>
            {i > 0 && <span className={`mx-2 h-px w-6 sm:w-10 ${done || now ? "bg-neutral-950" : "bg-neutral-300"}`} aria-hidden />}
            <span className={`mr-2 flex h-5 w-5 items-center justify-center rounded-full border text-[10px] ${done ? "border-neutral-950 bg-neutral-950 text-white" : now ? "border-neutral-950" : "border-neutral-300 text-neutral-400"}`}>{done ? "✓" : i + 1}</span>
            <span className={done || now ? "text-neutral-950" : "text-neutral-400"}>{s}</span>
          </li>
        );
      })}
      {stopped && <li className="ml-3 rounded-full border border-neutral-300 px-2 py-0.5 text-neutral-500">{stopped}</li>}
    </ol>
  );
}
