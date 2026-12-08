import { can, type CurrentUser } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, label } from "@/lib/format";
import { DOC_KINDS } from "@/lib/services/documents";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Card, Empty } from "@/components/ui";
import { deleteDocument, uploadDocument } from "@/app/(app)/documents/actions";

export function size(n: number) {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

// Uploaded files for a customer (and optionally one booking), with an upload form.
export async function DocumentList({ user, customerId, bookingId = null, title = "Documents", bookingOnly = false }: {
  user: CurrentUser; customerId: number; bookingId?: number | null; title?: string; bookingOnly?: boolean;
}) {
  const docs = await query<{ id: string; kind: string; title: string; file_name: string; size_bytes: number; created_at: string; booking_id: string | null; staff: string | null }>(
    `SELECT d.id, d.kind, d.title, d.file_name, d.size_bytes, d.created_at::text, d.booking_id, u.name AS staff
       FROM crm.documents d LEFT JOIN auth.users u ON u.id = d.uploaded_by
      WHERE d.customer_id = $1 AND ($2::bigint IS NULL OR NOT $3 OR d.booking_id = $2)
      ORDER BY d.created_at DESC LIMIT 100`, [customerId, bookingId, bookingOnly]);
  const canEdit = can(user, "documents.edit");
  return (
    <Card title={title}>
      {docs.length === 0 ? <Empty>No documents yet.</Empty> : docs.map((d) => (
        <div key={d.id} className="flex items-center gap-3 border-b border-neutral-100 py-2.5 text-sm last:border-0">
          <span className="w-24 shrink-0 text-xs text-neutral-500">{label(d.kind)}</span>
          <a href={`/files/documents/${d.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline" title={d.file_name}>{d.title}</a>
          <span className="text-xs text-neutral-500">{size(d.size_bytes)} · {date(d.created_at)}{d.booking_id && !bookingOnly ? ` · #${d.booking_id}` : ""}</span>
          {canEdit && <form action={deleteDocument}><input type="hidden" name="id" value={d.id} />
            <button className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100" aria-label={`Delete ${d.title}`}>Delete</button></form>}
        </div>))}
      {canEdit && (
        <ActionForm action={uploadDocument} resetOnSuccess className="mt-4 grid grid-cols-2 gap-3 border-t border-neutral-100 pt-4">
          <input type="hidden" name="customer_id" value={customerId} />
          {bookingId && <input type="hidden" name="booking_id" value={bookingId} />}
          <Field label="Type" name="kind" required id={`kind_${bookingId ?? customerId}`} defaultValue="passport" options={DOC_KINDS.map((k) => ({ value: k, label: label(k) }))} />
          <Field label="Title" name="title" id={`doc_title_${bookingId ?? customerId}`} placeholder="e.g. Passport - Ahmed" />
          <div className="col-span-2">
            <label className="lbl" htmlFor={`file_${bookingId ?? customerId}`}>File (PDF, JPG, PNG, WebP · max 8 MB) *</label>
            <input id={`file_${bookingId ?? customerId}`} name="file" type="file" required data-max-bytes={8 * 1024 * 1024} accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" className="input" />
          </div>
          <div className="col-span-2"><Submit variant="outline">Upload</Submit></div>
        </ActionForm>
      )}
    </Card>
  );
}
