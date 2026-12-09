import "server-only";
import { queryOne } from "../db";
import { str, num, dateStr, oneOf, id, FormError, NotFoundError } from "../forms";
import { todayISO } from "../format";

export const CURRENCIES = ["QAR", "USD", "AED", "SAR", "EUR", "GBP", "INR", "KWD", "OMR", "BHD", "TRY", "AZN", "GEL"] as const;

// Amount in the business currency. A cost in another currency is converted with the
// rate typed in, and the original amount and rate are kept for reference.
function readAmount(fd: FormData) {
  const currency = oneOf(fd, "currency", CURRENCIES, "QAR");
  const entered = num(fd, "amount", { required: true, min: 0.01 })!;
  if (currency === "QAR") return { amount: entered, currency: null, orig: null, rate: null };
  const rate = num(fd, "fx_rate", { required: true, min: 0.000001 });
  if (!rate) throw new FormError("Enter the exchange rate (1 unit of the other currency in QAR).");
  return { amount: Math.round(entered * rate * 100) / 100, currency, orig: entered, rate };
}

export const EXPENSE_CATEGORIES = ["flight", "hotel", "transport", "visa", "tour", "insurance", "other"] as const;

// A cost paid (or to be paid) to a vendor for one booking.
export async function addExpense(bookingId: number, fd: FormData, actorId: number | null) {
  const category = oneOf(fd, "category", EXPENSE_CATEGORIES);
  const { amount, currency, orig, rate } = readAmount(fd);
  if (amount > 10_000_000) throw new FormError("amount is too large");
  const vendorId = str(fd, "vendor_id") ? id(fd.get("vendor_id")) : null;
  const description = str(fd, "description", { max: 200 });
  const paid = fd.get("paid") === "on" || fd.get("paid") === "true";
  const paidOn = paid ? dateStr(fd, "paid_on") ?? todayISO() : null;
  const row = await queryOne<{ id: string }>(
    `INSERT INTO finance.expenses (booking_id, vendor_id, category, description, amount, paid, paid_on, created_by, currency, orig_amount, fx_rate)
     SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11 WHERE EXISTS (SELECT 1 FROM ops.bookings WHERE id = $1) RETURNING id`,
    [bookingId, vendorId, category, description, amount, paid, paidOn, actorId, currency, orig, rate]);
  if (!row) throw new NotFoundError("Booking not found");
  return { id: Number(row.id), category, amount };
}

export async function toggleExpensePaid(expenseId: number) {
  const row = await queryOne<{ booking_id: string; paid: boolean; amount: string; category: string }>(
    `UPDATE finance.expenses SET paid = NOT paid, paid_on = CASE WHEN paid THEN NULL ELSE $2::date END
      WHERE id = $1 RETURNING booking_id, paid, amount, category`, [expenseId, todayISO()]);
  if (!row) throw new NotFoundError("Expense not found");
  return row;
}

export async function deleteExpense(expenseId: number) {
  const row = await queryOne<{ booking_id: string; amount: string; category: string }>(
    "DELETE FROM finance.expenses WHERE id = $1 RETURNING booking_id, amount, category", [expenseId]);
  if (!row) throw new NotFoundError("Expense not found");
  return row;
}

// Correct a cost: type, vendor, amount (and currency) and description.
export async function updateExpense(expenseId: number, fd: FormData) {
  const category = oneOf(fd, "category", EXPENSE_CATEGORIES);
  const { amount, currency, orig, rate } = readAmount(fd);
  if (amount > 10_000_000) throw new FormError("amount is too large");
  const vendorId = str(fd, "vendor_id") ? id(fd.get("vendor_id")) : null;
  const description = str(fd, "description", { max: 200 });
  const row = await queryOne<{ booking_id: string; old_amount: string }>(
    `UPDATE finance.expenses e SET category = $2, vendor_id = $3, description = $4, amount = $5, currency = $6, orig_amount = $7, fx_rate = $8
       FROM (SELECT id, amount AS old_amount FROM finance.expenses WHERE id = $1) o
      WHERE e.id = o.id RETURNING e.booking_id, o.old_amount`,
    [expenseId, category, vendorId, description, amount, currency, orig, rate]);
  if (!row) throw new NotFoundError("Expense not found");
  return { ...row, amount, category };
}
