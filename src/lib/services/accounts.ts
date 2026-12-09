import "server-only";
import { queryOne } from "../db";
import { str, num, dateStr, oneOf, FormError, NotFoundError } from "../forms";
import { todayISO } from "../format";
import { METHODS } from "./enquiries";

export const OFFICE_CATEGORIES = ["rent", "salary", "utilities", "marketing", "office", "transport", "bank_fees", "government", "tax", "other"] as const;

// A general business expense (not tied to one booking).
export async function addOfficeExpense(fd: FormData, actorId: number | null) {
  const spentOn = dateStr(fd, "spent_on", { required: true })!;
  const category = oneOf(fd, "category", OFFICE_CATEGORIES);
  const amount = num(fd, "amount", { required: true, min: 0.01 })!;
  if (amount > 10_000_000) throw new FormError("amount is too large");
  const payee = str(fd, "payee", { max: 120 });
  const description = str(fd, "description", { max: 200 });
  const dueOn = dateStr(fd, "due_on");
  const paid = fd.get("paid") === "on" || fd.get("paid") === "true";
  if (paid && dueOn && dueOn > spentOn) throw new FormError("You ticked \"Already paid\" and also gave a due date. Untick it for a bill to pay later, or remove the due date.");
  const method = paid ? oneOf(fd, "method", METHODS, "cash") : null;
  const paidOn = paid ? dateStr(fd, "paid_on") ?? spentOn : null;
  const reference = str(fd, "reference", { max: 120 });
  const row = await queryOne<{ id: string }>(
    `INSERT INTO finance.office_expenses (spent_on, category, payee, description, amount, due_on, paid, paid_on, method, reference, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [spentOn, category, payee, description, amount, dueOn, paid, paidOn, method, reference, actorId]);
  return { id: Number(row!.id), category, amount, paid };
}

// Mark an office expense paid (today, by the chosen method) or back to unpaid.
export async function setOfficeExpensePaid(expenseId: number, paid: boolean, method?: string | null) {
  const m = paid ? ((METHODS as readonly string[]).includes(method ?? "") ? method : "cash") : null;
  const row = await queryOne<{ category: string; amount: string; payee: string | null }>(
    `UPDATE finance.office_expenses SET paid = $2, paid_on = CASE WHEN $2 THEN $3::date END, method = $4
      WHERE id = $1 RETURNING category, amount, payee`, [expenseId, paid, todayISO(), m]);
  if (!row) throw new NotFoundError("Expense not found");
  return row;
}

export async function deleteOfficeExpense(expenseId: number) {
  const row = await queryOne<{ category: string; amount: string; spent_on: string }>(
    "DELETE FROM finance.office_expenses WHERE id = $1 RETURNING category, amount, spent_on::text", [expenseId]);
  if (!row) throw new NotFoundError("Expense not found");
  return row;
}

