"use client";
import Link from "next/link";
import { useOptimistic, useState, useTransition, type DragEvent } from "react";
import { moveLead } from "@/app/(app)/enquiries/actions";

export type BoardLead = {
  id: string; name: string; destination: string; travel_date: string | null; pax: number; budget: string | null;
  status: string; staff: string | null; follow_up_date: string | null; created_at: string; booking_id: string | null; balance: string | null;
};
const COLUMNS = [
  ["new", "New"], ["follow_up", "Contacted · follow-up"], ["confirmed", "Confirmed"], ["booked", "Won · booked"], ["cancelled", "Lost"],
] as const;
const DROPPABLE = new Set(["new", "follow_up", "confirmed", "cancelled"]);

const fmtDate = (d: string | null) => d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : null;
const money = (v: string | null, cur: string) => v ? `${cur} ${Number(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}` : null;

function dueText(l: BoardLead, today: string) {
  if (l.status === "follow_up" && l.follow_up_date) {
    const days = Math.round((Date.parse(l.follow_up_date) - Date.parse(today)) / 86400000);
    if (days < 0) return { text: `late ${-days} d`, late: true };
    if (days === 0) return { text: "today", late: true };
    if (days === 1) return { text: "tomorrow", late: false };
    return { text: fmtDate(l.follow_up_date)!, late: false };
  }
  if (l.status === "new") {
    const h = Math.max(0, Math.round((Date.now() - Date.parse(l.created_at)) / 3600000));
    return { text: h < 1 ? "just now" : h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`, late: h >= 24 };
  }
  return null;
}

// Kanban board of leads. Drag a card to change its stage (desktop). On a phone,
// columns scroll sideways and a card opens the lead.
export function LeadBoard({ leads, today, currency, canEdit, more }: { leads: BoardLead[]; today: string; currency: string; canEdit: boolean; more: Record<string, number> }) {
  const [items, move] = useOptimistic(leads, (cur, m: { id: string; status: string }) => cur.map((l) => l.id === m.id ? { ...l, status: m.status } : l));
  const [, start] = useTransition();
  const [over, setOver] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const onDrop = (status: string) => (e: DragEvent) => {
    e.preventDefault(); setOver(null);
    const id = e.dataTransfer.getData("text/lead");
    const lead = items.find((l) => l.id === id);
    if (!lead || lead.status === status) return;
    if (status === "booked") { setMsg("To book, open the lead and use Create booking (it needs the price and payment)."); return; }
    if (lead.status === "booked") { setMsg("This lead is already booked. Open the trip to change it."); return; }
    setMsg(null);
    start(async () => {
      move({ id, status });
      const res = await moveLead(Number(id), status);
      if (res?.error) setMsg(res.error);
    });
  };

  return (
    <>
      {msg && <p role="status" className="mb-3 rounded-lg border border-neutral-950 bg-white px-3 py-2 text-sm">{msg}</p>}
      <div className="-mx-4 overflow-x-auto px-4 pb-2 lg:mx-0 lg:px-0">
        <div className="grid min-w-[1050px] grid-cols-5 gap-3">
          {COLUMNS.map(([status, title]) => {
            const col = items.filter((l) => l.status === status);
            const drop = canEdit && DROPPABLE.has(status);
            return (
              <section key={status} aria-label={title}
                onDragOver={drop ? (e) => { e.preventDefault(); setOver(status); } : undefined}
                onDragLeave={drop ? () => setOver((o) => (o === status ? null : o)) : undefined}
                onDrop={canEdit ? onDrop(status) : undefined}
                className={`min-h-[300px] rounded-xl p-2 transition-colors ${over === status ? "bg-neutral-200 ring-2 ring-neutral-950" : "bg-neutral-100"}`}>
                <h2 className="flex items-center justify-between px-1.5 pb-2 pt-1 text-[13px] font-semibold">
                  {title}<span className="text-xs font-medium text-neutral-500">{col.length + (more[status] ?? 0)}</span>
                </h2>
                {col.map((l) => {
                  const due = dueText(l, today);
                  const value = l.status === "booked"
                    ? (Number(l.balance) > 0 ? `Trip #${l.booking_id} · owes ${money(l.balance, currency)}` : `Trip #${l.booking_id} · paid`)
                    : money(l.budget, currency);
                  return (
                    <Link key={l.id} href={`/enquiries/${l.id}`} draggable={canEdit && l.status !== "booked"}
                      onDragStart={(e) => { e.dataTransfer.setData("text/lead", l.id); e.dataTransfer.effectAllowed = "move"; }}
                      className="mb-2 block rounded-lg border border-neutral-200 bg-white p-3 text-[12.5px] hover:border-neutral-950">
                      <p className="truncate text-[13.5px] font-semibold">{l.name}</p>
                      <p className="truncate text-neutral-500">{[l.destination, fmtDate(l.travel_date), `${l.pax} pax`].filter(Boolean).join(" · ")}</p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <b className="truncate text-xs">{value ?? "-"}</b>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {due && <span className={due.late ? "font-bold" : "text-neutral-500"}>{due.text}</span>}
                          {l.staff && <span title={l.staff} className="flex h-5 w-5 items-center justify-center rounded-full bg-neutral-200 text-[10px] font-bold">{l.staff.charAt(0).toUpperCase()}</span>}
                        </span>
                      </div>
                    </Link>
                  );
                })}
                {(more[status] ?? 0) > 0 && <p className="px-1.5 py-1 text-xs text-neutral-500">+ {more[status]} more · use the list view</p>}
                {col.length === 0 && !more[status] && <p className="px-1.5 py-6 text-center text-xs text-neutral-400">{drop ? "Drop a lead here" : "None"}</p>}
              </section>
            );
          })}
        </div>
      </div>
    </>
  );
}
