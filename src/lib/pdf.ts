import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { query, queryOne } from "./db";
import { COMPANY_KEYS, getConfig } from "./config";
import { date, label, money, time, todayISO } from "./format";

// PDF invoices and travel vouchers, drawn with pdf-lib (no browser, no extra service).
// Black and white, A4, to match the app.

const A4: [number, number] = [595.28, 841.89];
const M = 48; // page margin
const BLACK = rgb(0.04, 0.04, 0.04);
const GREY = rgb(0.45, 0.45, 0.45);
const LINE = rgb(0.85, 0.85, 0.85);

// Built-in PDF fonts only know Western characters. Anything else becomes "?"
// instead of breaking the whole file.
function clean(s: string | null | undefined) {
  return (s ?? "")
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/ /g, " ")
    .replace(/[^\x20-\x7e¡-ÿ]/g, "?");
}

class Doc {
  page!: PDFPage;
  y = 0;
  constructor(public pdf: PDFDocument, public font: PDFFont, public bold: PDFFont) { this.newPage(); }
  newPage() { this.page = this.pdf.addPage(A4); this.y = A4[1] - M; }
  need(h: number) { if (this.y - h < M + 30) this.newPage(); }
  text(s: string, x: number, opts: { size?: number; bold?: boolean; color?: typeof BLACK; right?: number } = {}) {
    const f = opts.bold ? this.bold : this.font;
    const size = opts.size ?? 10;
    const t = clean(s);
    const w = f.widthOfTextAtSize(t, size);
    this.page.drawText(t, { x: opts.right !== undefined ? opts.right - w : x, y: this.y, size, font: f, color: opts.color ?? BLACK });
  }
  // Wraps text into lines that fit the width.
  wrap(s: string, width: number, size = 10, bold = false) {
    const f = bold ? this.bold : this.font;
    const out: string[] = [];
    for (const para of clean(s).split(/\n/)) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) > width && line) { out.push(line); line = word; } else line = next;
      }
      out.push(line);
    }
    return out;
  }
  rule(color = LINE) {
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: A4[0] - M, y: this.y }, thickness: 0.7, color });
  }
  down(h: number) { this.y -= h; }
}

type Company = Record<(typeof COMPANY_KEYS)[number], string | undefined>;

async function start(title: string, ref: string, company: Company) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${title} ${ref}`);
  pdf.setProducer("TravelDesk");
  pdf.setCreator("TravelDesk");
  const d = new Doc(pdf, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold));
  const right = A4[0] - M;
  // Header: company on the left, document title on the right.
  d.text(company.company_name || "TravelDesk", M, { size: 18, bold: true });
  d.text(title.toUpperCase(), 0, { size: 18, bold: true, right });
  d.down(16);
  const contact = [company.company_phone, company.company_email].filter(Boolean).join("  ·  ");
  const lines = [...(company.company_address ? d.wrap(company.company_address, 280, 9) : []), contact,
    company.company_reg_no ? `CR / Tax no: ${company.company_reg_no}` : ""].filter(Boolean);
  const startY = d.y;
  for (const l of lines) { d.text(l, M, { size: 9, color: GREY }); d.down(12); }
  const endY = d.y;
  d.y = startY;
  d.text(ref, 0, { size: 10, bold: true, right }); d.down(12);
  d.text(`Date: ${date(todayISO())}`, 0, { size: 9, color: GREY, right });
  d.y = Math.min(endY, d.y - 12) - 8;
  d.rule(BLACK);
  d.down(22);
  return d;
}

function finish(d: Doc, footer: string) {
  const pages = d.pdf.getPages();
  pages.forEach((p, i) => {
    const t = clean(`${footer}   ·   Page ${i + 1} of ${pages.length}`);
    p.drawText(t, { x: M, y: M - 18, size: 8, font: d.font, color: GREY });
  });
  return d.pdf.save();
}

type Booking = {
  id: string; name: string; phone: string; email: string | null; nationality: string | null; passport_no: string | null;
  destination: string; start_date: string; end_date: string | null; pax: number; total_amount: string; status: string;
  package: string | null; days: number | null; notes: string | null;
};

async function loadBooking(bookingId: number) {
  return queryOne<Booking>(
    `SELECT b.id, c.name, c.phone, c.email, c.nationality, c.passport_no, b.destination, b.start_date::text, b.end_date::text,
            b.pax, b.total_amount, b.status, p.name AS package, p.days, b.notes
       FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id LEFT JOIN ops.packages p ON p.id = b.package_id
      WHERE b.id = $1`, [bookingId]);
}

function keyValues(d: Doc, rows: [string, string][], x: number, labelW = 90) {
  for (const [k, v] of rows) {
    if (!v) continue;
    d.text(k, x, { size: 9, color: GREY });
    d.text(v, x + labelW, { size: 10 });
    d.down(14);
  }
}

export async function invoicePdf(bookingId: number) {
  const [b, payments, company] = await Promise.all([
    loadBooking(bookingId),
    query<{ paid_at: string; method: string; reference: string | null; amount: string }>(
      "SELECT paid_at::text, method, reference, amount FROM finance.payments WHERE booking_id = $1 ORDER BY paid_at", [bookingId]),
    getConfig([...COMPANY_KEYS]),
  ]);
  if (!b) return null;
  const ref = `INV-${String(b.id).padStart(5, "0")}`;
  const d = await start("Invoice", ref, company);
  const right = A4[0] - M;

  d.text("BILL TO", M, { size: 8, bold: true, color: GREY }); d.down(14);
  d.text(b.name, M, { size: 12, bold: true }); d.down(14);
  for (const l of [b.phone, b.email].filter(Boolean) as string[]) { d.text(l, M, { size: 10 }); d.down(13); }
  d.down(14);

  // Line items: the trip, then paid and balance.
  const tripDates = `${date(b.start_date)}${b.end_date ? ` - ${date(b.end_date)}` : ""}`;
  d.text("DESCRIPTION", M, { size: 8, bold: true, color: GREY });
  d.text("AMOUNT", 0, { size: 8, bold: true, color: GREY, right });
  d.down(8); d.rule(); d.down(18);
  const desc = `${b.package ? `${b.package} - ` : ""}${b.destination} trip, ${tripDates}, ${b.pax} traveller${b.pax === 1 ? "" : "s"}`;
  const lines = d.wrap(desc, 360);
  d.text(money(b.total_amount), 0, { size: 10, bold: true, right });
  for (const l of lines) { d.text(l, M, { size: 10 }); d.down(14); }
  d.text(`Booking #${b.id}${b.status === "cancelled" ? " (cancelled)" : ""}`, M, { size: 9, color: GREY }); d.down(10);
  d.rule(); d.down(22);

  const paid = payments.reduce((s, p) => s + Number(p.amount), 0);
  const balance = Number(b.total_amount) - paid;
  const total = (k: string, v: string, strong = false) => {
    d.text(k, 360, { size: strong ? 11 : 10, bold: strong }); d.text(v, 0, { size: strong ? 11 : 10, bold: strong, right }); d.down(16);
  };
  total("Total", money(b.total_amount));
  total("Paid", money(paid));
  total("Balance due", money(balance), true);
  d.down(14);

  if (payments.length) {
    d.need(40 + payments.length * 14);
    d.text("PAYMENTS RECEIVED", M, { size: 8, bold: true, color: GREY }); d.down(8); d.rule(); d.down(16);
    for (const p of payments) {
      d.need(16);
      d.text(date(p.paid_at), M, { size: 9 });
      d.text(`${label(p.method)}${p.reference ? ` · ${p.reference}` : ""}`, M + 100, { size: 9 });
      d.text(money(p.amount), 0, { size: 9, right });
      d.down(14);
    }
    d.down(10);
  }
  d.need(60);
  d.text(balance <= 0.001 ? "PAID IN FULL - thank you." : `Please pay the balance of ${money(balance)} before travel.`, M, { size: 10, bold: true });
  d.down(18);
  if (company.invoice_note) for (const l of d.wrap(company.invoice_note, A4[0] - 2 * M, 9)) { d.need(14); d.text(l, M, { size: 9, color: GREY }); d.down(12); }
  return { bytes: await finish(d, `${company.company_name || "TravelDesk"} · ${ref}`), fileName: `${ref}.pdf` };
}

export async function voucherPdf(bookingId: number) {
  const [b, ops, visas, company] = await Promise.all([
    loadBooking(bookingId),
    query<{ op_date: string; op_time: string | null; type: string; title: string; vendor: string | null; vendor_phone: string | null }>(
      `SELECT o.op_date::text, o.op_time::text, o.type, o.title, v.name AS vendor, v.phone AS vendor_phone
         FROM ops.operations o LEFT JOIN ops.vendors v ON v.id = o.vendor_id
        WHERE o.booking_id = $1 ORDER BY o.op_date, o.op_time NULLS LAST LIMIT 200`, [bookingId]),
    query<{ traveller: string; country: string; visa_type: string; status: string; visa_no: string | null; valid_until: string | null }>(
      `SELECT traveller, country, visa_type, status, visa_no, valid_until::text FROM crm.visas
        WHERE booking_id = $1 AND status <> 'cancelled' ORDER BY traveller LIMIT 50`, [bookingId]),
    getConfig([...COMPANY_KEYS]),
  ]);
  if (!b) return null;
  const ref = `VCH-${String(b.id).padStart(5, "0")}`;
  const d = await start("Travel voucher", ref, company);
  const right = A4[0] - M;

  d.text(b.destination, M, { size: 16, bold: true }); d.down(18);
  d.text(`${date(b.start_date)}${b.end_date ? `  to  ${date(b.end_date)}` : ""}`, M, { size: 11 }); d.down(24);
  keyValues(d, [
    ["Lead traveller", b.name], ["Phone", b.phone], ["Travellers", String(b.pax)], ["Nationality", b.nationality ?? ""],
    ["Passport no.", b.passport_no ?? ""], ["Package", b.package ?? ""], ["Booking ref.", `#${b.id}`],
    ["Status", b.status === "cancelled" ? "CANCELLED - not valid for travel" : label(b.status)],
  ], M);
  d.down(10);

  d.text("ITINERARY AND SERVICES", M, { size: 8, bold: true, color: GREY }); d.down(8); d.rule(); d.down(16);
  if (ops.length === 0) { d.text("Your detailed schedule will be shared by our team.", M, { size: 10, color: GREY }); d.down(16); }
  for (const o of ops) {
    const lines = d.wrap(`${label(o.type)}: ${o.title}${o.vendor ? ` - ${o.vendor}${o.vendor_phone ? ` (${o.vendor_phone})` : ""}` : ""}`, 360);
    d.need(lines.length * 13 + 6);
    d.text(`${date(o.op_date)}${o.op_time ? `  ${time(o.op_time)}` : ""}`, M, { size: 9, bold: true });
    for (const l of lines) { d.text(l, M + 130, { size: 9 }); d.down(13); }
    d.down(3);
  }
  d.down(10);

  if (visas.length) {
    d.need(50);
    d.text("VISAS", M, { size: 8, bold: true, color: GREY }); d.down(8); d.rule(); d.down(16);
    for (const v of visas) {
      d.need(16);
      d.text(v.traveller, M, { size: 9, bold: true });
      d.text(`${v.country} ${label(v.visa_type)} - ${label(v.status)}${v.visa_no ? ` · No. ${v.visa_no}` : ""}`, M + 130, { size: 9 });
      if (v.valid_until) d.text(`valid until ${date(v.valid_until)}`, 0, { size: 9, right });
      d.down(14);
    }
    d.down(10);
  }
  if (b.notes) { d.need(40); for (const l of d.wrap(b.notes, A4[0] - 2 * M, 9)) { d.text(l, M, { size: 9 }); d.down(12); } d.down(8); }

  d.need(40);
  d.rule(); d.down(16);
  d.text(`Please carry this voucher and your passport. For help during your trip call ${company.company_phone || "our office"}.`, M, { size: 9 });
  return { bytes: await finish(d, `${company.company_name || "TravelDesk"} · ${ref}`), fileName: `${ref}.pdf` };
}
