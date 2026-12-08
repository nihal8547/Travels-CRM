# Travels-CRM

A web app to run a travel business: enquiries, payments, bookings, daily operations, price master, vendors, automatic WhatsApp/email notifications and reports. Minimal black-and-white UI.

**Main flow:** Enquiry → Mark as paid (records the payment and creates the booking in one step) → Booking and operations.
Quotations are optional: add one to an enquiry only when a customer asks.

## Stack

- **Next.js 16** (App Router). Every page is rendered on the server, and all filtering, totals, balances, validation and permission checks run on the server or in PostgreSQL. The browser only gets HTML and a very small amount of JavaScript (sidebar and forms).
- **PostgreSQL 14+** with plain parameterised SQL through one shared `pg` connection pool (no ORM).
- Cookie sessions signed with `jose` (httpOnly, 12 hours), passwords hashed with `bcryptjs`.

### Database schemas (`db/schema.sql`)

| Schema    | Tables |
|-----------|--------|
| `auth`    | `users` |
| `crm`     | `customers`, `enquiries`, `quotations` |
| `ops`     | `packages` (price master), `vendors`, `bookings`, `operations` |
| `finance` | `payments` |
| `notify`  | `webhooks`, `config` (old `settings`, `log` no longer used) |

## Pages

| Page | What it does |
|------|--------------|
| Login | Email and password, rate-limited |
| Dashboard | Today's numbers, recent enquiries, today's operations, overdue follow-ups and balances due |
| Enquiries | List with status tabs and search, new enquiry form, detail with status, follow-up date and **Mark as paid** |
| Customers | Created automatically from enquiries (matched by phone). Profile, passport, history |
| Bookings | Upcoming, balance due, past. Detail with payments, balance, status and trip tasks |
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

Every page and every action checks a permission (25 in total, listed in `src/lib/permissions.ts`). There are two built-in roles. **Admin** always has everything and can't be changed, and **Staff** covers daily work and can be edited. You can add your own roles, such as Accounts or Operations. Some safety rules apply:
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
- Mark as paid and Record payment lock the row, so double clicks can't create two bookings or overpay.
- Login is rate-limited (8 tries per 15 minutes per IP and email) and gives the same message for a wrong email or password.
- The Docker image caps the JavaScript heap at 384 MB (`NODE_OPTIONS`). Under sustained load the live heap levels off near 100 MB and the container near 300 MB.
- The app runs as a non-root user in Docker, and PostgreSQL is not published outside the Docker network.
- Security headers: `X-Frame-Options: DENY`, `nosniff`, strict referrer policy; no `X-Powered-By`.
