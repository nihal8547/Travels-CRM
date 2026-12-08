import "server-only";
import { query, queryOne, transaction } from "../db";
import { str, oneOf, id, FormError, NotFoundError } from "../forms";

export const DOC_KINDS = ["passport", "visa", "ticket", "hotel_voucher", "id_card", "photo", "other"] as const;
export const MAX_BYTES = 8 * 1024 * 1024;

// The file type is taken from the file's first bytes, never from its name or the
// browser, so a renamed .exe or .html can't be uploaded as a "PDF".
function sniff(b: Uint8Array): { mime: string; ext: string } | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((x, k) => b[i + k] === x);
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return { mime: "application/pdf", ext: "pdf" };
  if (at(0, 0xff, 0xd8, 0xff)) return { mime: "image/jpeg", ext: "jpg" };
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { mime: "image/png", ext: "png" };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { mime: "image/webp", ext: "webp" };
  return null;
}

// Keeps letters, digits, dot, dash, underscore and spaces; never a path.
export function safeFileName(name: string, ext: string) {
  const base = name.split(/[\\/]/).pop()!.replace(/\.[^.]*$/, "").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().slice(0, 80) || "document";
  return `${base}.${ext}`;
}

export async function uploadDocument(fd: FormData, actorId: number | null) {
  const customerId = id(fd.get("customer_id"));
  const bookingId = str(fd, "booking_id") ? id(fd.get("booking_id")) : null;
  const kind = oneOf(fd, "kind", DOC_KINDS, "other");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) throw new FormError("Choose a file to upload.");
  if (file.size > MAX_BYTES) throw new FormError("The file is bigger than 8 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniff(bytes);
  if (!type) throw new FormError("Only PDF, JPG, PNG or WebP files can be uploaded.");
  const fileName = safeFileName(file.name, type.ext);
  const title = str(fd, "title", { max: 120 }) ?? fileName.replace(/\.[^.]+$/, "");

  return transaction(async (c) => {
    if (bookingId) {
      const { rows: [b] } = await c.query("SELECT 1 FROM ops.bookings WHERE id = $1 AND customer_id = $2", [bookingId, customerId]);
      if (!b) throw new FormError("That booking does not belong to this customer.");
    }
    const { rows: [d] } = await c.query<{ id: string }>(
      `INSERT INTO crm.documents (customer_id, booking_id, kind, title, file_name, mime, size_bytes, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [customerId, bookingId, kind, title, fileName, type.mime, bytes.length, actorId]);
    await c.query("INSERT INTO crm.document_files (document_id, data) VALUES ($1,$2)", [d.id, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)]);
    return { id: Number(d.id), title, kind, customerId, bookingId };
  });
}

export async function deleteDocument(docId: number) {
  const row = await queryOne<{ title: string; customer_id: string; booking_id: string | null }>(
    "DELETE FROM crm.documents WHERE id = $1 RETURNING title, customer_id, booking_id", [docId]);
  if (!row) throw new NotFoundError("Document not found");
  return row;
}

export async function readDocument(docId: number) {
  const rows = await query<{ file_name: string; mime: string; data: Buffer }>(
    `SELECT d.file_name, d.mime, f.data FROM crm.documents d JOIN crm.document_files f ON f.document_id = d.id WHERE d.id = $1`, [docId]);
  return rows[0] ?? null;
}
