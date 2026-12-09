# Go-live checklist

Do these once, on the server, before the office starts using the app for real.

## 1. New secrets

Make new values; never reuse one that was ever pasted in a chat, email or screenshot.

```bash
openssl rand -base64 48   # SESSION_SECRET (signing out everyone is expected)
openssl rand -hex 32      # CRON_SECRET, and the automation/webhook secret used with n8n
openssl rand -base64 24   # POSTGRES_PASSWORD (only on a fresh install)
```

Put them in `.env`, update the same secret in n8n (the workflow that calls the app or receives its
webhooks), then `docker compose up -d`. Old values stop working at once.

## 2. HTTPS

The login cookie is marked secure in production, so the app must be opened over `https://`.

1. Point your domain (for example `crm.yourcompany.qa`) to the server's IP with a DNS A record.
2. In `.env`: `DOMAIN=crm.yourcompany.qa` and `APP_PORT=127.0.0.1:3000` (the app is then only reachable through HTTPS).
3. `docker compose --profile https up -d`

Caddy gets and renews the certificate by itself. Open `https://crm.yourcompany.qa`.

## 3. Off-site backups

Daily backups are kept on the same server. If the server or its disk fails, they are lost with it,
so copy them somewhere else as well.

1. Install rclone on your own computer and run `rclone config` to add a remote, for example
   Google Drive named `gdrive` (S3, Backblaze B2, Dropbox and FTP also work).
2. Copy the resulting config file to the server as `deploy/rclone.conf` (it holds a login; it is
   ignored by git, keep it private).
3. In `.env`: `OFFSITE_REMOTE=gdrive:travels-crm-backups` (and optionally `OFFSITE_KEEP_DAYS=90`).
4. `docker compose --profile https --profile offsite up -d`
5. Next day, check the folder in Google Drive has a `traveldesk-YYYY-MM-DD_HHMM.dump` file, and
   `docker compose logs offsite` says `ok`.

Once a month, restore the latest backup into a test database to be sure it works
(see "Backups and restore" in the README).

## 4. Email

Customer emails go through the notification webhook (n8n). In n8n, add SMTP credentials
(for Hostinger mail: host `smtp.hostinger.com`, port 465, SSL, your full email address and its
password) and use them in the email step of the workflow. Send one test enquiry with your own
email address to check.

## 5. Company details and staff

- Settings → Company: name, address, phone, CR number, invoice note. These print on every PDF.
- Settings → Staff: one account per person. Give office staff the **Staff** role. Only owners and
  managers should have **Admin**: it can edit booking prices, void payments, cancel and refund
  (`bookings.manage`) and see Accounts.
- Remove or disable any test accounts.

## 6. First day

- Enter real vendor costs on each booking, so profit is right (the app warns about trips without costs).
- Enter office expenses (rent, salaries, bills) for the month.
- At month end, Finance → Accounts → **Profit and loss PDF**.
