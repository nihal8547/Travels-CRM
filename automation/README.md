# WhatsApp & email automation (n8n + Evolution API)

All automatic messages are planned and sent by n8n. They are not sent by the CRM.
n8n keeps its own Postgres database, **travels_automation**, which no other project uses.

```
CRM ──POST /webhook/travels/events──▶ n8n "Travels · CRM Events" ──▶ travels_automation (auto.ingest_event)
CRM ──POST /webhook/travels/control─▶ n8n "Travels · WhatsApp And Settings" (QR, status, settings, templates, history)
n8n "Travels · Send Queue" (every 5 min + on each event) ──▶ Evolution API (instance travels-crm) / SMTP
n8n "Travels · Daily Jobs": 8 AM staff report, WhatsApp health check every 10 min (email alert), 2 AM sync from CRM
```

## Database

`travels_automation.sql` creates schema `auto`. It is idempotent, so it is safe to run again after changes.
All the rules live in SQL functions, so the n8n workflows stay small:

| Function | Purpose |
|---|---|
| `auto.ingest_event(jsonb)` | Saves the contact and trip, ignores a repeated `event_id`, and (re)plans the reminders |
| `auto.claim_due(n)` | Picks the messages that are due (parallel-safe), skips ones that no longer apply, and renders the text |
| `auto.mark_result(...)` | Logs a send. Retries up to 3 times (10 and 20 min apart), then alerts staff |
| `auto.queue_digest()` | 8 AM staff report |
| `auto.record_wa_state(state)` | Stores the WhatsApp state and returns `down`/`up` only when it changes |
| `auto.get_config()`, `save_settings`, `save_template`, `history` | Used by the CRM settings pages |

Each message has a unique `dedupe_key`, so nothing is sent twice. Changing a trip date cancels the old reminders and plans new ones.
A reminder that was already sent is never sent again.

## Messages

Travellers get an enquiry thank-you, a booking confirmation, and reminders 7 days before (documents), 5 days before
(only if a balance is due), 2 days before, the day before at 6 PM (with pickup time) and on the travel day at 8 AM
(with the emergency number). They also get a pickup reminder 2 hours before, a welcome-back message the day after the trip,
a passport warning 60 days before expiry, and a message when the trip date changes or the booking is cancelled.
Staff get new enquiry alerts, the 8 AM report and failed message alerts, on WhatsApp and optionally by email.
No traveller messages are sent during quiet hours (default 21:00 to 08:00, Asia/Qatar), except the travel-day and pickup reminders.

## n8n credentials

| Name | Type | Notes |
|---|---|---|
| Travels Automation DB | Postgres | Same server as "Postgres account 2", database `travels_automation` |
| Travels SMTP | SMTP | Mailbox used for email alerts |
| Travels CRM Secret | Header Auth | Name `x-travels-secret`, value = CRM `AUTOMATION_SECRET` |
| Header Auth account | Header Auth | Existing Evolution API key (`apikey`) |

## Invoice PDF

`payment.received` / `booking.created` (and `invoice.send`, from the **Send invoice on WhatsApp** button on a booking)
carry the booking's invoice PDF as `invoice: { file_name, base64 }`. n8n never fetches anything from the CRM.
`auto.attach_invoice` puts it on the queued booking confirmation (or the `invoice` message); the Send Queue then uses
Evolution `sendMedia` (WhatsApp document) instead of `sendText`, and attaches it to the email. The PDF is not stored in
`auto.events` and is cleared from the message once it is sent.
