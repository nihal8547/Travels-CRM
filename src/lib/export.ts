import "server-only";
import { query } from "./db";
import type { Permission } from "./permissions";
import type { Sheet } from "./xlsx";

const LIMIT = 50_000;
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

// Each sheet: who may export it, and how to load it. Dates filter on when the record was created
// (bookings on trip start, payments on payment date).
export const EXPORTS: Record<string, { title: string; perm: Permission; load: (from: string, to: string) => Promise<Sheet> }> = {
  enquiries: { title: "Enquiries", perm: "enquiries.view", load: async (from, to) => ({
    name: "Enquiries",
    columns: ["ID", "Date", "Customer", "Phone", "Email", "Destination", "Travel date", "Pax", "Budget", "Source", "Status", "Follow-up", "Assigned to", "Notes"],
    rows: (await query<Record<string, string | null>>(
      `SELECT e.id, to_char(e.created_at, 'YYYY-MM-DD') AS created, c.name, c.phone, c.email, e.destination, e.travel_date::text, e.pax, e.budget,
              e.source, e.status, e.follow_up_date::text, u.name AS staff, e.notes
         FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id LEFT JOIN auth.users u ON u.id = e.assigned_to
        WHERE e.created_at::date BETWEEN $1 AND $2 ORDER BY e.id LIMIT ${LIMIT}`, [from, to]))
      .map((r) => [n(r.id), r.created, r.name, r.phone, r.email, r.destination, r.travel_date, n(r.pax), n(r.budget), r.source, r.status, r.follow_up_date, r.staff, r.notes]),
  }) },
  customers: { title: "Customers", perm: "customers.view", load: async () => ({
    name: "Customers",
    columns: ["ID", "Name", "Phone", "Email", "Nationality", "Passport no.", "Passport expiry", "Added", "Notes"],
    rows: (await query<Record<string, string | null>>(
      `SELECT id, name, phone, email, nationality, passport_no, passport_expiry::text, to_char(created_at, 'YYYY-MM-DD') AS created, notes
         FROM crm.customers ORDER BY id LIMIT ${LIMIT}`))
      .map((r) => [n(r.id), r.name, r.phone, r.email, r.nationality, r.passport_no, r.passport_expiry, r.created, r.notes]),
  }) },
  bookings: { title: "Bookings", perm: "bookings.view", load: async (from, to) => ({
    name: "Bookings",
    columns: ["ID", "Customer", "Traveller", "Phone", "Destination", "Start", "End", "Pax", "Package", "Status", "Price", "Paid (after refunds)", "Balance", "Sale", "Vendor costs", "Profit"],
    rows: (await query<Record<string, string | null>>(
      `SELECT b.id, c.name, b.traveller_name, c.phone, b.destination, b.start_date::text, b.end_date::text, b.pax, p.name AS package, b.status, b.total_amount,
              m.paid, m.balance, m.sale, m.cost, m.profit
         FROM ops.bookings b JOIN ops.booking_money m ON m.id = b.id JOIN crm.customers c ON c.id = b.customer_id LEFT JOIN ops.packages p ON p.id = b.package_id
        WHERE b.start_date BETWEEN $1 AND $2 ORDER BY b.start_date, b.id LIMIT ${LIMIT}`, [from, to]))
      .map((r) => [n(r.id), r.name, r.traveller_name, r.phone, r.destination, r.start_date, r.end_date, n(r.pax), r.package, r.status, n(r.total_amount), n(r.paid), n(r.balance), n(r.sale), n(r.cost), n(r.profit)]),
  }) },
  payments: { title: "Payments", perm: "payments.view", load: async (from, to) => ({
    name: "Payments",
    columns: ["ID", "Date", "Booking", "Customer", "Type", "Method", "Reference", "Received by", "Amount"],
    rows: (await query<Record<string, string | null>>(
      `SELECT p.id, to_char(p.paid_at, 'YYYY-MM-DD HH24:MI') AS paid_at, p.booking_id, c.name, p.kind, p.method, p.reference, u.name AS staff, p.amount
         FROM finance.money p JOIN ops.bookings b ON b.id = p.booking_id JOIN crm.customers c ON c.id = b.customer_id
         LEFT JOIN auth.users u ON u.id = p.received_by
        WHERE p.paid_at::date BETWEEN $1 AND $2 ORDER BY p.paid_at LIMIT ${LIMIT}`, [from, to]))
      .map((r) => [n(r.id), r.paid_at, n(r.booking_id), r.name, r.kind, r.method, r.reference, r.staff, n(r.amount)]),
  }) },
  expenses: { title: "Expenses", perm: "expenses.view", load: async (from, to) => ({
    name: "Expenses",
    columns: ["ID", "Booking", "Trip start", "Category", "Vendor", "Description", "Amount", "Paid", "Paid on", "Currency", "Original amount", "Rate"],
    rows: (await query<Record<string, string | null | boolean>>(
      `SELECT e.id, e.booking_id, b.start_date::text, e.category, v.name AS vendor, e.description, e.amount, e.paid, e.paid_on::text, e.currency, e.orig_amount, e.fx_rate
         FROM finance.expenses e JOIN ops.bookings b ON b.id = e.booking_id LEFT JOIN ops.vendors v ON v.id = e.vendor_id
        WHERE b.start_date BETWEEN $1 AND $2 ORDER BY b.start_date, e.id LIMIT ${LIMIT}`, [from, to]))
      .map((r) => [n(r.id), n(r.booking_id), r.start_date as string, r.category as string, r.vendor as string, r.description as string, n(r.amount), r.paid ? "Yes" : "No", r.paid_on as string, r.currency as string, r.orig_amount ? n(r.orig_amount) : null, r.fx_rate ? n(r.fx_rate) : null]),
  }) },
  office_expenses: { title: "Office expenses", perm: "accounts.view", load: async (from, to) => ({
    name: "Office expenses",
    columns: ["ID", "Date", "Category", "Paid to", "Details", "Amount", "Paid", "Paid on", "Method", "Reference", "Due on"],
    rows: (await query<Record<string, string | null | boolean>>(
      `SELECT id, spent_on::text, category, payee, description, amount, paid, paid_on::text, method, reference, due_on::text
         FROM finance.office_expenses WHERE spent_on BETWEEN $1 AND $2 ORDER BY spent_on, id LIMIT ${LIMIT}`, [from, to]))
      .map((r) => [n(r.id), r.spent_on as string, r.category as string, r.payee as string, r.description as string, n(r.amount), r.paid ? "Yes" : "No", r.paid_on as string, r.method as string, r.reference as string, r.due_on as string]),
  }) },
  receivables: { title: "To receive (today)", perm: "accounts.view", load: async () => ({
    name: "To receive",
    columns: ["Booking", "Customer", "Phone", "Destination", "Trip start", "Total", "Paid", "Balance"],
    rows: (await query<Record<string, string | null>>(
      `SELECT b.id, coalesce(b.traveller_name, c.name) AS name, c.phone, b.destination, b.start_date::text, b.total_amount, m.paid, m.balance
         FROM ops.bookings b JOIN ops.booking_money m ON m.id = b.id JOIN crm.customers c ON c.id = b.customer_id
        WHERE m.balance > 0 ORDER BY b.start_date LIMIT ${LIMIT}`))
      .map((r) => [n(r.id), r.name, r.phone, r.destination, r.start_date, n(r.total_amount), n(r.paid), n(r.balance)]),
  }) },
  visas: { title: "Visas", perm: "visas.view", load: async (from, to) => ({
    name: "Visas",
    columns: ["ID", "Traveller", "Customer", "Country", "Type", "Status", "Applied", "Decision", "Visa no.", "Valid from", "Valid until", "Fee"],
    rows: (await query<Record<string, string | null>>(
      `SELECT v.id, v.traveller, c.name, v.country, v.visa_type, v.status, v.applied_on::text, v.decision_on::text, v.visa_no,
              v.valid_from::text, v.valid_until::text, v.fee
         FROM crm.visas v JOIN crm.customers c ON c.id = v.customer_id
        WHERE v.created_at::date BETWEEN $1 AND $2 ORDER BY v.id LIMIT ${LIMIT}`, [from, to]))
      .map((r) => [n(r.id), r.traveller, r.name, r.country, r.visa_type, r.status, r.applied_on, r.decision_on, r.visa_no, r.valid_from, r.valid_until, n(r.fee)]),
  }) },
  operations: { title: "Daily operations", perm: "operations.view", load: async (from, to) => ({
    name: "Operations",
    columns: ["ID", "Date", "Time", "Type", "Task", "Booking", "Vendor", "Assigned to", "Status"],
    rows: (await query<Record<string, string | null>>(
      `SELECT o.id, o.op_date::text, o.op_time::text, o.type, o.title, o.booking_id, v.name AS vendor, u.name AS staff, o.status
         FROM ops.operations o LEFT JOIN ops.vendors v ON v.id = o.vendor_id LEFT JOIN auth.users u ON u.id = o.assigned_to
        WHERE o.op_date BETWEEN $1 AND $2 ORDER BY o.op_date, o.op_time LIMIT ${LIMIT}`, [from, to]))
      .map((r) => [n(r.id), r.op_date, r.op_time?.slice(0, 5), r.type, r.title, n(r.booking_id), r.vendor, r.staff, r.status]),
  }) },
};
