// All permissions in the app, grouped for the Roles page.
// Shared by server and client code (no server-only imports here).
export const PERMISSION_GROUPS = [
  { area: "Dashboard", items: [["dashboard.view", "See dashboard"]] },
  { area: "Enquiries", items: [["enquiries.view", "See enquiries"], ["enquiries.edit", "Add and update enquiries"], ["enquiries.pay", "Mark enquiries as paid"]] },
  { area: "Customers", items: [["customers.view", "See customers"], ["customers.edit", "Edit customer details"]] },
  { area: "Bookings", items: [["bookings.view", "See bookings"], ["bookings.edit", "Mark trips completed"], ["bookings.manage", "Edit booking price and dates, void payments, cancel and refund"]] },
  { area: "Payments", items: [["payments.view", "See payments"], ["payments.record", "Record payments"]] },
  { area: "Daily Operations", items: [["operations.view", "See operations"], ["operations.edit", "Add and complete tasks"]] },
  { area: "Price Master", items: [["packages.view", "See packages and prices"], ["packages.edit", "Add and hide packages"]] },
  { area: "Vendors", items: [["vendors.view", "See vendors"], ["vendors.edit", "Add vendors"]] },
  { area: "Quotations", items: [["quotations.view", "See quotations"], ["quotations.edit", "Add and update quotations"]] },
  { area: "Notifications", items: [["notifications.view", "See WhatsApp and email message history"]] },
  { area: "Visas", items: [["visas.view", "See visa applications"], ["visas.edit", "Add and update visas"]] },
  { area: "Documents", items: [["documents.view", "See and download documents, invoices and vouchers"], ["documents.edit", "Upload and delete documents"]] },
  { area: "Expenses & Profit", items: [["expenses.view", "See costs and profit"], ["expenses.edit", "Add and remove expenses"]] },
  { area: "Accounts", items: [["accounts.view", "See accounts: revenue, office expenses, receivables, payables, profit and loss"], ["accounts.edit", "Add office expenses and mark bills paid"]] },
  { area: "Commissions", items: [["commissions.view", "See own commission and target"], ["commissions.manage", "See everyone's, set rates and targets"]] },
  { area: "Reports", items: [["reports.view", "See reports"], ["audit.view", "See activity log"], ["data.export", "Export to Excel"]] },
  { area: "Settings", items: [["staff.manage", "Manage staff accounts"], ["roles.manage", "Manage roles and permissions"], ["templates.manage", "Edit message templates"], ["whatsapp.manage", "Connect WhatsApp and set message alerts"], ["integrations.manage", "Manage API keys, webhooks and connections"], ["company.manage", "Edit company details (invoices)"], ["backup.manage", "Download database backups"]] },
] as const;

export type Permission = (typeof PERMISSION_GROUPS)[number]["items"][number][0];
export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i[0])) as Permission[];
export function isPermission(v: string): v is Permission {
  return (ALL_PERMISSIONS as string[]).includes(v);
}
