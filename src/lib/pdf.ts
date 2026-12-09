import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { query, queryOne } from "./db";
import { COMPANY_KEYS, getConfig } from "./config";
import { date, label, money, time, todayISO } from "./format";
import { monthly, periodSummary } from "./finance";

// PDF invoices, receipts, vouchers and reports, drawn with pdf-lib (no browser, no extra service).
// Black and white, A4, to match the app. Noto Sans is used for Latin text and Noto Sans
// Arabic for Arabic words, so Arabic names and addresses print correctly.

const A4: [number, number] = [595.28, 841.89];
const M = 48; // page margin
const BLACK = rgb(0.04, 0.04, 0.04);
const GREY = rgb(0.45, 0.45, 0.45);
const LINE = rgb(0.85, 0.85, 0.85);

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
let fontBytes: Promise<Record<"latin" | "latinBold" | "arabic" | "arabicBold", Uint8Array>> | null = null;
function loadFonts() {
  // Read once per server process.
  fontBytes ??= (async () => {
    const [latin, latinBold, arabic, arabicBold] = await Promise.all(
      ["NotoSans-Regular.ttf", "NotoSans-Bold.ttf", "NotoSansArabic-Regular.ttf", "NotoSansArabic-Bold.ttf"].map((f) => readFile(path.join(FONT_DIR, f))));
    return { latin, latinBold, arabic, arabicBold };
  })().catch((e) => { fontBytes = null; throw e; });
  return fontBytes;
}

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Characters the fonts don't have become "?" instead of breaking the whole file.
function clean(s: string | null | undefined) {
  return (s ?? "")
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/\u00a0/g, " ")
    .replace(/[^\x20-\x7e\u00a1-\u024f\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF·€£₹]/g, "?");
}

type Fonts = { latin: PDFFont; latinBold: PDFFont; arabic: PDFFont; arabicBold: PDFFont };
type Piece = { text: string; font: PDFFont };

// Splits a line into words, each with the right font, in the order they are drawn left to right.
// The font engine shapes the letters of one Arabic word; word order (right to left) is done here.
function layout(s: string, f: Fonts, bold: boolean): Piece[] {
  const words = s.split(/( +)/).filter((w) => w.length);
  if (!words.some((w) => ARABIC.test(w))) return [{ text: s, font: bold ? f.latinBold : f.latin }];
  const isAr = (w: string) => ARABIC.test(w);
  // Group runs of Arabic words (spaces between them belong to the run).
  type Group = { ar: boolean; words: string[] };
  const groups: Group[] = [];
  for (const w of words) {
    const ar = isAr(w) || (w.trim() === "" && groups.at(-1)?.ar === true);
    const g = groups.at(-1);
    if (g && g.ar === ar) g.words.push(w); else groups.push({ ar, words: [w] });
  }
  const rtl = isAr(words.find((w) => /[A-Za-z\u0600-\u06FF]/.test(w)) ?? "");
  const ordered = rtl ? [...groups].reverse() : groups;
  const out: Piece[] = [];
  for (const g of ordered) {
    const ws = g.ar ? [...g.words].reverse() : g.words;
    for (const w of ws) out.push({ text: w, font: isAr(w) ? (bold ? f.arabicBold : f.arabic) : (bold ? f.latinBold : f.latin) });
  }
  return out;
}

class Doc {
  page!: PDFPage;
  y = 0;
  font: PDFFont;
  bold: PDFFont;
  constructor(public pdf: PDFDocument, public fonts: Fonts) { this.font = fonts.latin; this.bold = fonts.latinBold; this.newPage(); }
  newPage() { this.page = this.pdf.addPage(A4); this.y = A4[1] - M; }
  need(h: number) { if (this.y - h < M + 30) this.newPage(); }
  width(s: string, size: number, bold = false) {
    return layout(clean(s), this.fonts, bold).reduce((w, p) => w + p.font.widthOfTextAtSize(p.text, size), 0);
  }
  text(s: string, x: number, opts: { size?: number; bold?: boolean; color?: typeof BLACK; right?: number; page?: PDFPage; y?: number } = {}) {
    const size = opts.size ?? 10;
    const pieces = layout(clean(s), this.fonts, !!opts.bold);
    const w = pieces.reduce((t, p) => t + p.font.widthOfTextAtSize(p.text, size), 0);
    let cx = opts.right !== undefined ? opts.right - w : x;
    for (const p of pieces) {
      (opts.page ?? this.page).drawText(p.text, { x: cx, y: opts.y ?? this.y, size, font: p.font, color: opts.color ?? BLACK });
      cx += p.font.widthOfTextAtSize(p.text, size);
    }
  }
  // Wraps text into lines that fit the width.
  wrap(s: string, width: number, size = 10, bold = false) {
    const out: string[] = [];
    for (const para of clean(s).split(/\n/)) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (this.width(next, size, bold) > width && line) { out.push(line); line = word; } else line = next;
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

async function start(title: string, ref: string, company: Company, docDate: string = todayISO()) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${title} ${ref}`);
  pdf.setProducer("TravelDesk");
  pdf.setCreator("TravelDesk");
  pdf.registerFontkit(fontkit);
  const bytes = await loadFonts();
  const [latin, latinBold, arabic, arabicBold] = await Promise.all(
    [bytes.latin, bytes.latinBold, bytes.arabic, bytes.arabicBold].map((b) => pdf.embedFont(b, { subset: true })));
  const d = new Doc(pdf, { latin, latinBold, arabic, arabicBold });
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
  d.text(`Date: ${date(docDate)}`, 0, { size: 9, color: GREY, right });
  d.y = Math.min(endY, d.y - 12) - 8;
  d.rule(BLACK);
  d.down(22);
  return d;
}

function finish(d: Doc, footer: string) {
  const pages = d.pdf.getPages();
  pages.forEach((p, i) => {
    d.text(`${footer}   ·   Page ${i + 1} of ${pages.length}`, M, { size: 8, color: GREY, page: p, y: M - 18 });
  });
  return d.pdf.save();
}

type Booking = {
  id: string; name: string; phone: string; email: string | null; nationality: string | null; passport_no: string | null;
  destination: string; start_date: string; end_date: string | null; pax: number; total_amount: string; status: string;
  package: string | null; days: number | null; notes: string | null; traveller_name: string | null; invoice_date: string | null;
};

async function loadBooking(bookingId: number) {
  return queryOne<Booking>(
    `SELECT b.id, c.name, c.phone, c.email, c.nationality, c.passport_no, b.destination, b.start_date::text, b.end_date::text,
            b.pax, b.total_amount, b.status, p.name AS package, p.days, b.notes, b.traveller_name, b.invoice_date::text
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
    query<{ paid_at: string; method: string; reference: string | null; amount: string; kind: string }>(
      "SELECT paid_at::text, method, reference, amount, kind FROM finance.money WHERE booking_id = $1 ORDER BY paid_at", [bookingId]),
    getConfig([...COMPANY_KEYS]),
  ]);
  if (!b) return null;
  const ref = `INV-${String(b.id).padStart(5, "0")}`;
  const d = await start("Invoice", ref, company, b.invoice_date ?? todayISO());
  const right = A4[0] - M;

  d.text("BILL TO", M, { size: 8, bold: true, color: GREY }); d.down(14);
  d.text(b.traveller_name ?? b.name, M, { size: 12, bold: true }); d.down(14);
  if (b.traveller_name) { d.text(`Contact: ${b.name}`, M, { size: 10 }); d.down(13); }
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
  const refunded = -payments.filter((p) => p.kind === "refund").reduce((s, p) => s + Number(p.amount), 0);
  const cancelled = b.status === "cancelled";
  const balance = cancelled ? 0 : Number(b.total_amount) - paid;
  const total = (k: string, v: string, strong = false) => {
    d.text(k, 340, { size: strong ? 11 : 10, bold: strong }); d.text(v, 0, { size: strong ? 11 : 10, bold: strong, right }); d.down(16);
  };
  total("Total", money(b.total_amount));
  total("Paid", money(paid + refunded));
  if (refunded > 0) total("Refunded", `- ${money(refunded)}`);
  if (cancelled) total("Cancellation charge", money(paid), true);
  else total("Balance due", money(balance), true);
  d.down(14);

  if (payments.length) {
    d.need(40 + payments.length * 14);
    d.text("PAYMENTS AND REFUNDS", M, { size: 8, bold: true, color: GREY }); d.down(8); d.rule(); d.down(16);
    for (const p of payments) {
      d.need(16);
      d.text(date(p.paid_at), M, { size: 9 });
      d.text(`${p.kind === "refund" ? "Refund · " : ""}${label(p.method)}${p.reference ? ` · ${p.reference}` : ""}`, M + 100, { size: 9 });
      d.text(money(p.amount), 0, { size: 9, right });
      d.down(14);
    }
    d.down(10);
  }
  d.need(60);
  d.text(cancelled ? "This booking is cancelled." : balance <= 0.001 ? "PAID IN FULL - thank you." : `Please pay the balance of ${money(balance)} before travel.`, M, { size: 10, bold: true });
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
    ["Lead traveller", b.traveller_name ?? b.name], ["Contact", b.traveller_name ? b.name : ""], ["Phone", b.phone], ["Travellers", String(b.pax)], ["Nationality", b.nationality ?? ""],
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

// A receipt (or refund note) for one payment.
export async function receiptPdf(paymentId: number) {
  const [p, company] = await Promise.all([
    queryOne<{ id: string; booking_id: string; kind: string; amount: string; method: string; reference: string | null; paid_at: string; staff: string | null }>(
      `SELECT p.id, p.booking_id, p.kind, p.amount, p.method, p.reference, (p.paid_at AT TIME ZONE current_setting('TimeZone'))::date::text AS paid_at, u.name AS staff
         FROM finance.payments p LEFT JOIN auth.users u ON u.id = p.received_by WHERE p.id = $1 AND p.voided_at IS NULL`, [paymentId]),
    getConfig([...COMPANY_KEYS]),
  ]);
  if (!p) return null;
  const [b, sums] = await Promise.all([
    loadBooking(Number(p.booking_id)),
    queryOne<{ paid: string; balance: string }>("SELECT paid, balance FROM ops.booking_money WHERE id = $1", [p.booking_id]),
  ]);
  if (!b) return null;
  const refund = p.kind === "refund";
  const ref = `${refund ? "RFD" : "RCPT"}-${String(p.id).padStart(5, "0")}`;
  const d = await start(refund ? "Refund note" : "Receipt", ref, company, p.paid_at);
  const right = A4[0] - M;
  d.text(refund ? "PAID TO" : "RECEIVED FROM", M, { size: 8, bold: true, color: GREY }); d.down(14);
  d.text(b.traveller_name ?? b.name, M, { size: 12, bold: true }); d.down(14);
  if (b.traveller_name) { d.text(`Contact: ${b.name}`, M, { size: 10 }); d.down(13); }
  d.text(b.phone, M, { size: 10 }); d.down(26);
  d.text(refund ? "AMOUNT REFUNDED" : "AMOUNT RECEIVED", M, { size: 8, bold: true, color: GREY }); d.down(24);
  d.text(money(p.amount), M, { size: 24, bold: true }); d.down(30);
  keyValues(d, [
    ["For", `Booking #${b.id} · ${b.destination} trip, ${date(b.start_date)}`], ["Method", label(p.method)], ["Reference", p.reference ?? ""],
    ["Received by", refund ? "" : p.staff ?? ""], ["Paid so far", money(sums?.paid)], ["Balance", b.status === "cancelled" ? "Booking cancelled" : money(sums?.balance)],
  ], M, 100);
  d.down(30); d.rule(); d.down(16);
  d.text(refund ? "Refund issued by" : "Thank you for your payment.", M, { size: 10, bold: true });
  d.text("Signature: ____________________", 0, { size: 10, right });
  return { bytes: await finish(d, `${company.company_name || "TravelDesk"} · ${ref}`), fileName: `${ref}.pdf` };
}

// Profit and loss statement for a period (a month, a year, any range), with month-by-month lines.
export async function reportPdf(from: string, to: string) {
  const [s, months, cats, company] = await Promise.all([
    periodSummary(from, to),
    monthly(from, to),
    query<{ category: string; total: string }>(
      "SELECT category, sum(amount) AS total FROM finance.office_expenses WHERE spent_on BETWEEN $1 AND $2 GROUP BY category ORDER BY sum(amount) DESC", [from, to]),
    getConfig([...COMPANY_KEYS]),
  ]);
  const ref = `${date(from)} - ${date(to)}`;
  const d = await start("Profit and loss", ref, company);
  const right = A4[0] - M;
  const row = (k: string, v: string, o: { bold?: boolean; note?: string; indent?: number } = {}) => {
    d.need(18);
    d.text(k, M + (o.indent ?? 0), { size: 10, bold: o.bold });
    if (o.note) d.text(o.note, M + 210, { size: 8, color: GREY });
    d.text(v, 0, { size: 10, bold: o.bold, right });
    d.down(16);
  };
  const minus = (v: number) => (v ? `- ${money(v)}` : money(0));
  d.text("PROFIT AND LOSS (TRIPS STARTING IN THE PERIOD)", M, { size: 8, bold: true, color: GREY }); d.down(8); d.rule(); d.down(16);
  row("Sales", money(s.sales), { note: `${s.trips} trips` });
  if (s.kept || s.cancelled) row("Kept from cancelled trips", money(s.kept), { note: `${s.cancelled} cancelled` });
  row("Vendor costs", minus(s.costs), { note: "hotels, flights, transport, visas" });
  d.rule(); d.down(14);
  row("Gross profit", money(s.gross), { bold: true });
  row("Office expenses", minus(s.office), { note: "rent, salaries, bills, marketing" });
  for (const c of cats) row(label(c.category), money(c.total), { indent: 14 });
  d.rule(BLACK); d.down(16);
  row("Net profit", money(s.net), { bold: true, note: s.sales + s.kept > 0 ? `${Math.round((s.net / (s.sales + s.kept)) * 100)}% of sales` : undefined });
  if (s.missing_costs) {
    d.down(4);
    for (const l of d.wrap(`Note: ${s.missing_costs} trip(s) worth ${money(s.missing_sales)} have no vendor costs entered yet, so profit may be too high.`, A4[0] - 2 * M, 9, true)) { d.text(l, M, { size: 9, bold: true }); d.down(12); }
  }
  d.down(16);
  d.text("CASH FLOW (MONEY THAT MOVED IN THE PERIOD)", M, { size: 8, bold: true, color: GREY }); d.down(8); d.rule(); d.down(16);
  row("Received from customers", money(s.received));
  if (s.refunds) row("Refunded to customers", minus(s.refunds));
  row("Paid to vendors", minus(s.vendor_paid));
  row("Office expenses paid", minus(s.office_paid));
  d.rule(BLACK); d.down(16);
  row("Net cash", money(s.cash), { bold: true });
  if (months.length > 1) {
    d.down(16); d.need(60);
    d.text("BY MONTH", M, { size: 8, bold: true, color: GREY }); d.down(8); d.rule(); d.down(16);
    const cols = [["Sales", 230], ["Vendor costs", 320], ["Office", 400], ["Net profit", right]] as const;
    d.text("Month", M, { size: 8, bold: true, color: GREY });
    for (const [h, x] of cols) d.text(h, 0, { size: 8, bold: true, color: GREY, right: x });
    d.down(14);
    for (const m of months) {
      d.need(16);
      d.text(new Date(`${m.month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }), M, { size: 9 });
      [m.sales + m.kept, m.costs, m.office, m.net].forEach((v, i) => d.text(money(v), 0, { size: 9, bold: i === 3, right: cols[i][1] }));
      d.down(14);
    }
  }
  d.down(16); d.need(40);
  for (const l of d.wrap("Sales and costs are counted in the month the trip starts. Cash is counted on the day money moved. Amounts in " + money(0).split(" ")[0] + ".", A4[0] - 2 * M, 8)) { d.text(l, M, { size: 8, color: GREY }); d.down(11); }
  return { bytes: await finish(d, `${company.company_name || "TravelDesk"} · Profit and loss ${ref}`), fileName: `profit-and-loss_${from}_${to}.pdf` };
}
