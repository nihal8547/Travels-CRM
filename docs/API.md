# TravelDesk REST API

Use the API to connect other apps (n8n, Zapier, Make, accounting software, your own scripts) to the CRM.

- **Base URL:** `https://your-domain/api/v1`
- **Auth:** create a key in **Integrations** (admin only) and send it on every request:
  `Authorization: Bearer tdk_...` (or the header `X-API-Key: tdk_...`)
- **Access levels:**
  - `read` can read data.
  - `write` can read data and also create enquiries, mark them paid, record payments and change booking status.
  - `form` only works with the public website form endpoint.
- **Format:** JSON in, JSON out. Dates are `YYYY-MM-DD`. Amounts are plain numbers in **QAR** (Qatari Riyal), or whatever `CURRENCY` is set to. `GET /api/v1` returns the currency.
- **Limits:** 120 requests a minute per key (set `API_RATE_PER_MINUTE` to change it). Lists return up to 100 items per page.
- The API follows the same rules as the web app. For example, a payment can't be more than the balance, and an enquiry can only be paid once.

## Enquiry status

| Status | How it is set |
|--------|---------------|
| `new` | A new enquiry |
| `follow_up` | Set by hand, or **automatically** when a follow-up date is given to a new enquiry (needs a follow-up date) |
| `confirmed` | Set by hand ("Mark confirmed"), or **automatically** when a quotation is approved |
| `booked` | **Automatically** when the enquiry is marked as paid and the booking is created. It can't be set by hand |
| `cancelled` | Set by hand ("Cancel enquiry"), or **automatically** when its booking is cancelled |

Once an enquiry is booked, it follows its booking. A cancelled booking makes the enquiry `cancelled`, and confirming or completing the booking again makes it `booked`.

## Responses

| Status | Meaning |
|--------|---------|
| 200 / 201 | `{ "data": ... }` |
| 401 | Missing, wrong or revoked key |
| 403 | The key's access level does not allow this |
| 404 | Not found |
| 409 | Duplicate |
| 422 | Validation error, `{ "error": "amount is required" }` |
| 429 | Rate limit, try again in a minute |

Lists return `{ "data": [...], "next_offset": 25 }`. Pass `?offset=25` to get the next page, and `next_offset` is `null` on the last page. `limit` can be from 1 to 100 (default 25).

## Endpoints

| Method | Path | Access | Description |
|--------|------|--------|-------------|
| GET | `/api/v1` | read | Check that the key works |
| GET | `/api/v1/enquiries?status=&q=` | read | List enquiries. `status` is new, follow_up, confirmed, booked or cancelled. `q` searches name, phone and destination |
| POST | `/api/v1/enquiries` | write | Create an enquiry. The customer is found by phone or created |
| GET | `/api/v1/enquiries/:id` | read | One enquiry with its quotations and its booking id |
| PATCH | `/api/v1/enquiries/:id` | write | Update status (new, follow_up, confirmed or cancelled), follow_up_date, assigned_to and notes |
| POST | `/api/v1/enquiries/:id/pay` | write | **Mark as paid**: records the payment and creates the booking |
| GET | `/api/v1/customers?q=` | read | List customers |
| GET | `/api/v1/customers/:id` | read | Customer with enquiries and bookings |
| GET | `/api/v1/bookings?status=&from=&to=` | read | List bookings with paid and balance. from and to filter the start date |
| GET | `/api/v1/bookings/:id` | read | Booking with payments and operations |
| PATCH | `/api/v1/bookings/:id` | write | Set `status`: confirmed, completed or cancelled. For cancelled, also `cancel_reason` and optional `refund_amount`, `refund_method` |
| POST | `/api/v1/bookings/:id/payments` | write | Record a payment |
| GET | `/api/v1/payments?from=&to=` | read | List payments |
| GET | `/api/v1/packages` | read | Active packages and prices |
| GET | `/api/v1/operations?date=` | read | Tasks for one day (default today) |
| POST | `/api/public/enquiries` | form key | Website form (see below) |

### Create an enquiry

```bash
curl -X POST https://your-domain/api/v1/enquiries \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"name":"Ahmed","phone":"+97455000000","email":"a@example.com","destination":"Dubai","travel_date":"2027-01-10","pax":2,"source":"whatsapp","notes":"Wants 4 star"}'
# 201 {"data":{"id":12,"customer_id":7}}
```

Fields: `name`*, `phone`*, `destination`*, `email`, `travel_date`, `pax`, `budget`, `notes`, `assigned_to` (user id), and `source` (phone, whatsapp, walk_in, website, referral or other). Fields marked * are required.

### Mark an enquiry as paid

```bash
curl -X POST https://your-domain/api/v1/enquiries/12/pay \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"total_amount":6000,"amount":2500,"method":"bank_transfer","reference":"TRX-1","start_date":"2027-01-10","end_date":"2027-01-14"}'
# 201 {"data":{"booking_id":5,"payment_id":9}}
```

`method` is cash, card, bank_transfer, online or other. You can also send `package_id`.

### Record a payment

```bash
curl -X POST https://your-domain/api/v1/bookings/5/payments \
  -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"amount":3500,"method":"cash"}'
# 201 {"data":{"payment_id":10,"balance":0}}
```

## Website form

Create a key with **Website form only** access. The Integrations page shows a ready-to-paste HTML form. The form posts to `POST /api/public/enquiries` with the fields `key`, `name`, `phone`, `email`, `destination`, `travel_date`, `pax` and `notes`, as a normal form post or JSON. Notes on how it behaves:
- The enquiry gets the source "website".
- It is limited to 10 enquiries per visitor per hour.
- A hidden `company` field catches spam bots.
- A normal form post gets a thank-you page back, and JSON gets JSON back.

## Webhooks (events sent to your app)

In **Integrations → Webhooks**, add a URL and choose events. Each event is sent as:

```
POST <your url>
Content-Type: application/json
X-TravelDesk-Event: enquiry.paid
X-TravelDesk-Signature: sha256=<hex HMAC-SHA256 of the raw body, keyed with the webhook secret>

{ "event": "enquiry.paid", "created_at": "2026-12-08T10:00:00.000Z", "data": { ... } }
```

| Event | Sent when | Data |
|-------|-----------|------|
| `enquiry.created` | A new enquiry is saved (web app, API or website form) | id, customer_id, name, phone, email, destination, travel_date, pax, source |
| `enquiry.updated` | Status, follow-up or assignee changes, by hand or automatically | id, status, follow_up_date, assigned_to. Automatic changes also have `auto: true` and a `reason` |
| `enquiry.paid` | An enquiry is marked as paid | enquiry_id, booking_id, payment_id, customer_id, destination, dates, total_amount, amount_paid, method |
| `payment.received` | Another payment is added to a booking | booking_id, payment_id, amount, method, reference, balance |
| `booking.status_changed` | A booking is confirmed, completed or cancelled | booking_id, status |
| `visa.status_changed` | A visa application is added or its status changes | id, customer_id, booking_id, traveller, country, visa_type, status (documents_pending, submitted, approved, rejected, cancelled), valid_until |

Verify the signature in Node.js:

```js
const crypto = require("crypto");
const expected = "sha256=" + crypto.createHmac("sha256", SECRET).update(rawBody).digest("hex");
const ok = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(req.headers["x-traveldesk-signature"]));
```

Each webhook call waits up to 8 seconds. The result of the last call is shown on the Integrations page, and **Send test** sends a `ping` event.

## WhatsApp and email messages

Automatic customer messages are posted as `{ channel: "whatsapp" | "email", to, message, event }` to the notification webhook URL set in **Integrations** (or `NOTIFY_WEBHOOK_URL` in `.env`). If a bearer token is set, it is sent as `Authorization: Bearer <token>`. A simple n8n workflow is a **Webhook** node, then an **IF** on `channel`, then the **WhatsApp Business Cloud** node or the **Send Email** node.

## Activity log

Every change made through the API is recorded in the app's **Activity Log** with the actor `API: <key name>`. Website form enquiries are recorded as `Website form`.
