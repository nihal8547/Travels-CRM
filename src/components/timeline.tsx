import { dateTime } from "@/lib/format";
import { timeline, type Target } from "@/lib/services/notes";
import { addNote } from "@/app/(app)/notes-actions";
import { ActionForm, Submit } from "./action-form";
import { Card, Empty } from "./ui";

const KIND_LABEL: Record<string, string> = { note: "Note", call: "Call", whatsapp: "WhatsApp", email: "Email", meeting: "Meeting", activity: "" };

// "Notes & activity": write a note or log a call, and see everything that happened.
export async function Timeline({ target, title = "Notes & activity", className = "" }: { target: Target; title?: string; className?: string }) {
  const items = await timeline(target);
  const [kind, tid] = target.enquiryId ? ["enquiry", target.enquiryId] : target.bookingId ? ["booking", target.bookingId] : ["customer", target.customerId];
  return (
    <Card title={title} className={className}>
      <ActionForm action={addNote} resetOnSuccess className="mb-3 space-y-2">
        <input type="hidden" name="target_kind" value={kind} />
        <input type="hidden" name="target_id" value={tid} />
        <label className="sr-only" htmlFor={`note-${kind}`}>Note</label>
        <textarea id={`note-${kind}`} name="body" required maxLength={4000} rows={2} placeholder="Write a note, or what the customer said on the call…" className="input" />
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={`kind-${kind}`}>Type</label>
          <select id={`kind-${kind}`} name="kind" defaultValue="note" className="input !w-auto">
            <option value="note">Note</option><option value="call">Call</option><option value="whatsapp">WhatsApp</option>
            <option value="email">Email</option><option value="meeting">Meeting</option>
          </select>
          <Submit variant="outline">Save note</Submit>
        </div>
      </ActionForm>
      {items.length === 0 ? <Empty>No notes yet.</Empty> : (
        <ol className="space-y-0">
          {items.map((i) => (
            <li key={i.key} className="flex gap-3 border-t border-neutral-100 py-2.5">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.kind === "activity" ? "border border-neutral-400" : "bg-neutral-950"}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className={`whitespace-pre-line break-words text-sm ${i.kind === "activity" ? "text-neutral-500" : ""}`}>
                  {KIND_LABEL[i.kind] && <b className="mr-1">{KIND_LABEL[i.kind]}:</b>}{i.text}
                </p>
                <p className="text-xs text-neutral-400">{dateTime(i.at)}{i.who ? ` · ${i.who}` : ""}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
