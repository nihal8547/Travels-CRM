import "server-only";
import { queryOne } from "../db";
import { str, num, dateStr, oneOf, id, FormError, NotFoundError } from "../forms";
import { todayISO } from "../format";

export const EXPENSE_CATEGORIES = ["flight", "hotel", "transport", "visa", "tour", "insurance", "other"] as const;

// A cost paid (or to be paid) to a vendor for one booking.
export async function addExpense(bookingId: number, fd: FormData, actorId: number | null) {
  const category = oneOf(fd, "category", EXPENSE_CATEGORIES);
  const amount = num(fd, "amount", { required: true, min: 0.01 })!;
  if (amount > 10_000_000) throw new FormError("amount is too large");
  const vendorId = str(fd, "vendor_id") ? id(fd.get("vendor_id")) : null;
  const description = str(fd, "description", { max: 200 });
  const paid = fd.get("paid") === "on" || fd.get("paid") === "true";
  const paidOn = paid ? dateStr(fd, "paid_on") ?? todayISO() : null;
  const row = await queryOne<{ id: string }>(
    `INSERT INTO finance.expenses (booking_id, vendor_id, category, description, amount, paid, paid_on, created_by)
     SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE EXISTS (SELECT 1 FROM ops.bookings WHERE id = $1) RETURNING id`,
    [bookingId, vendorId, category, description, amount, paid, paidOn, actorId]);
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
