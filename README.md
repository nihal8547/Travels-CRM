# Travels-CRM

A web app to run a travel business: enquiries, payments, bookings, accounts, daily operations, visas, customer documents, PDF invoices and vouchers, costs and profit, staff commissions, price master, vendors, automatic WhatsApp/email notifications, an activity log, Excel export, daily backups and reports. Minimal black-and-white UI.

**Main flow:** Enquiry → Create booking (records the first payment, or none for customers who pay later) → Booking and operations.

Before real use, follow [docs/GO-LIVE.md](docs/GO-LIVE.md) (new secrets, HTTPS, off-site backups, email).
Quotations are optional: add one to an enquiry only when a customer asks.

## Stack

- **Next.js 16** (App Router). Every page is rendered on the server, and all filtering, totals, balances, validation and permission checks run on the server or in PostgreSQL. The browser only gets HTML and a very small amount of JavaScript (sidebar and forms).
- **PostgreSQL 14+** with plain parameterised SQL through one shared `pg` connection pool (no ORM).
- Cookie sessions signed with `jose` (httpOnly, 12 hours), passwords hashed with `bcryptjs`.

### Database schemas (`db/schema.sql`)

| Schema    | Tables |
|-----------|--------|
| `auth`    | `users`, `roles`, `api_keys` |
| `crm`     | `customers`, `enquiries`, `quotations`, `visas`, `documents`, `document_files` (file bytes, kept apart so lists never load them) |
| `ops`     | `packages` (price master), `vendors`, `bookings`, `operations` |
| `finance` | `payments`, `expenses` (vendor costs per booking), `office_expenses` (rent, salaries, bills…), `staff_targets` |
| `notify`  | `webhooks`, `config` (old `settings`, `log` no longer used) |
| `audit`   | `log` (activity log: who changed what) |

## Pages

The sidebar is grouped into dropdowns: **Sales**, **Operations**, **Finance**, **Reports** and **Settings**. The group of the open page opens by itself, and the app remembers which groups you opened.

| Page | What it does |
|------|--------------|
| Login | Email and password, rate-limited |
| Dashboard | Today's numbers, recent enquiries, today's operations, overdue follow-ups and balances due |
| Enquiries | List with status tabs and search, new enquiry form, detail with status, follow-up date and **Mark as paid** |
| Customers | Created automatically from enquiries (matched by phone). Profile, passport, history |
| Bookings | Upcoming, balance due, past. Detail with payments, balance, status, trip tasks, costs and profit, visas, documents, and **Invoice PDF** / **Voucher PDF** buttons |
| Visas | Visa applications per traveller: status (documents pending, submitted, approved, rejected), dates, visa number, validity, fee. Tabs for in progress and expiring in 30 days; the dashboard warns about expiring visas |
| Documents | Every uploaded file (passport, visa, ticket, hotel voucher, ID, photo). Upload on a customer or booking page: PDF, JPG, PNG or WebP up to 8 MB |
| Accounts | **Summary**: net profit, money received and what is owed (with change vs last month), profit and loss, cash flow, a 12-month chart, a "what the words mean" box, quick ranges (this/last month, this/last year) and a **Profit and loss PDF**. **Money received**: payments and refunds by month, method and customer. **Office expenses**: rent, salaries, bills and other costs, paid or still due. **To receive**: open customer balances, grouped by age. **To pay**: unpaid vendor costs and office bills, with Mark paid |
| Expenses & Profit | Sale, vendor costs, profit and margin per booking for a date range, plus money collected from customers and paid out to vendors. Filter **No costs yet** to find trips whose costs were not entered |
| Booking page | Payments and refunds (each with a receipt PDF), **Void** a wrong entry with a reason, **Correct this booking** (price, dates, travellers, traveller name, invoice date), **Cancel** with a reason and optional refund, costs in any currency with an exchange rate, editable costs |
| Commissions | Sales, profit, monthly target progress and commission per staff member. Staff see only their own numbers |
| Activity Log | Who changed what and when, with filters. It can't be edited from the app |
| Payments | All payments by date range with totals |
| Daily Operations | Tasks for any day (pickups, departures, visas…), trips starting or ending, mark done |
| Price Master | Packages with price, cost and margin |
| Vendors | Hotels, airlines, transport, visa agents, guides |
| Quotations | Optional quotations across all enquiries |
| Notifications | Log of every WhatsApp and email message and whether it was sent |
| Reports | Monthly enquiries, conversion, sales, collected, profit, staff performance, top destinations |
| Settings → Integrations | API keys, webhooks to other apps, WhatsApp/email connection, website enquiry form |
| Settings → Staff | Staff accounts and their role |
| Settings → Roles & Permissions | Create roles and tick what each role can see and do |
| Settings → Message Templates | Text of the automatic WhatsApp/email messages |
| Settings → Company | Company name, address, phone, email, CR number and invoice note printed on PDFs |
| Settings → Backup & Export | Excel export (one sheet per area) and database backups (Backup now, and the daily backups) |

## Currency and time zone

Amounts are shown in **QAR** and dates follow **Asia/Qatar** time. Change `CURRENCY` and `APP_TIMEZONE` in `.env` if needed.

## Run with Docker (recommended)

```bash
cp .env.example .env
# Fill in SESSION_SECRET (openssl rand -base64 48), POSTGRES_PASSWORD, and AUTOMATION_URL / AUTOMATION_SECRET for WhatsApp
docker compose up -d --build
docker compose exec app node scripts/seed.mjs --email you@example.com --password 'YourStrongPass' --name "Your Name"
```

Open http://localhost:3000. The database schema is applied automatically every time the app starts (it is safe to repeat). PostgreSQL is not exposed outside Docker.

Add `--demo` to the seed command to load sample data.

## Run without Docker

```bash
npm install
cp .env.example .env        # set DATABASE_URL and SESSION_SECRET
npm run db:migrate
npm run db:seed -- --email you@example.com --password 'YourStrongPass' --name "Your Name"
npm run dev                 # or: npm run build && npm start
```

## Roles and permissions

Every page and every action checks a permission (40 in total, listed in `src/lib/permissions.ts`). There are two built-in roles. **Admin** always has everything and can't be changed, and **Staff** covers daily work and can be edited. You can add your own roles, such as Accounts or Operations. Some safety rules apply:
- Nobody can change their own role, or give a role or permission they don't have themselves.
- A role can't be deleted while staff still use it.
- Changes take effect on the user's next click.

## API and connecting other apps

A REST API (`/api/v1`) with API keys, outgoing webhooks signed with HMAC, and a public website enquiry form. Everything is set up from **Integrations** in the app. See [docs/API.md](docs/API.md).

## WhatsApp and email automation

WhatsApp messages (through Evolution API) and emails are planned and sent by **n8n**, which keeps its own database
(`travels_automation`, see [automation/README.md](automation/README.md)). The CRM only reports what happened:

- enquiry saved, payment received, booking cancelled or changed, pickup time added, customer details changed
  → `POST <AUTOMATION_URL>/events`
- n8n reads upcoming bookings every night from `GET /api/automation/sync` to catch anything it missed.

Set the n8n URL and secret in **Settings → Integrations** (or `AUTOMATION_URL` / `AUTOMATION_SECRET`), then open
**Settings → WhatsApp & Alerts** to scan the QR code, set staff numbers, alert emails, the emergency number and quiet hours.
Message texts are edited in **Settings → Message Templates**, and every message is listed under **Notifications**.

## Backups and restore

With Docker, the `backup` service saves a full database backup every day at `BACKUP_TIME` (default 02:30, Qatar time) into the `backups` volume and keeps `BACKUP_KEEP_DAYS` days (default 14). If the server was off at that time, the backup is made as soon as it is back. The app shows these files under **Settings → Backup & Export**, where you can download them. **Backup now** downloads a fresh full backup straight away.

Keep a copy off the server too: the optional `offsite` service copies every daily backup to Google Drive, S3 or other storage with rclone. See [docs/GO-LIVE.md](docs/GO-LIVE.md).

Restore a daily backup (this replaces all current data):

```bash
docker compose stop app
docker compose run --rm --entrypoint pg_restore backup --clean --if-exists --no-owner -d travels_crm /backups/traveldesk-2026-12-08_0230.dump
docker compose start app
```

Restore a file you downloaded:

```bash
docker compose stop app
docker compose exec -T db pg_restore --clean --if-exists --no-owner -U travels -d travels_crm < traveldesk-2026-12-08_0230.dump
docker compose start app
```

## Checks

```bash
npm run typecheck
npm run lint
npm run build
```

Set `DB_DEBUG=true` to log every SQL query with its time.

## Security and reliability notes

- One connection pool per process, created on first use; transactions always release their connection.
- All SQL uses `$1` parameters. Password hashes are never selected outside login.
- Every page, server action and API call checks permissions on the server; hiding a button is never the only protection.
- Create booking and Record payment lock the row, so double clicks can't create two bookings or overpay.

### How money is counted (one definition everywhere)

`ops.booking_money` (a view in `db/schema.sql`) is the single source for every page, report, export and PDF:

- **Sale** = trip price; for a cancelled trip, the money kept (paid minus refunded).
- **Vendor costs** count for cancelled trips too (money lost). Remove a cost the vendor gives back.
- **Profit** = sale − vendor costs. **Net profit** = profits − office expenses. Both by the month the trip starts.
- **Money received** = payments − refunds, by the day money moved (`finance.money`). Voided entries never count.
- Payments are never deleted: a wrong one is voided with a reason, and every change is in the activity log.
- Login is rate-limited (8 tries per 15 minutes per IP and email) and gives the same message for a wrong email or password.
- The Docker image caps the JavaScript heap at 384 MB (`NODE_OPTIONS`). Under sustained load the live heap levels off near 100 MB and the container near 300 MB.
- The app runs as a non-root user in Docker, and PostgreSQL is not published outside the Docker network.
- Security headers: `X-Frame-Options: DENY`, `nosniff`, strict referrer policy; no `X-Powered-By`.
- Uploaded files: the type is checked from the file's own bytes (not its name), names are cleaned, and files are only sent as downloads with `nosniff` and a sandbox policy, after a session and permission check.
- Excel export writes text as plain text, so a value starting with `=` never runs as a formula.
- Backup now is POST only with a same-site check, one at a time, and the database password is passed to `pg_dump` in the environment, not on the command line. The app can only read the backup folder.
- PDFs use the built-in PDF fonts, which cover English and Western European letters. Arabic text on an invoice shows as `?`.
