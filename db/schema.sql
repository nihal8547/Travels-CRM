-- Travels CRM database schema (PostgreSQL 14+)
-- Tables are grouped into schemas by business area.
--   auth    : roles, staff accounts, API keys
--   crm     : customers, enquiries, quotations
--   ops     : packages (price master), vendors, bookings, daily operations
--   finance : payments
--   notify  : notification log and settings
-- Safe to run more than once.

CREATE EXTENSION IF NOT EXISTS citext;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS crm;
CREATE SCHEMA IF NOT EXISTS ops;
CREATE SCHEMA IF NOT EXISTS finance;
CREATE SCHEMA IF NOT EXISTS notify;

-- ---------- auth ----------
-- Roles: each role has a list of permissions (see src/lib/permissions.ts).
-- "Admin" is a system role that always has every permission.
CREATE TABLE IF NOT EXISTS auth.roles (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        citext      NOT NULL UNIQUE,
  description text,
  permissions text[]      NOT NULL DEFAULT '{}',
  is_system   boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO auth.roles (name, description, permissions, is_system) VALUES
  ('Admin', 'Full access to everything', ARRAY[
    'dashboard.view','enquiries.view','enquiries.edit','enquiries.pay','customers.view','customers.edit',
    'bookings.view','bookings.edit','payments.view','payments.record','operations.view','operations.edit',
    'packages.view','packages.edit','vendors.view','vendors.edit','quotations.view','quotations.edit',
    'notifications.view','reports.view',
    'visas.view','visas.edit','documents.view','documents.edit','expenses.view','expenses.edit',
    'commissions.view','commissions.manage','audit.view','data.export','backup.manage','company.manage','accounts.view','accounts.edit','bookings.manage',
    'staff.manage','roles.manage','templates.manage','whatsapp.manage','integrations.manage'], true)
ON CONFLICT (name) DO UPDATE SET permissions = EXCLUDED.permissions, is_system = true;

INSERT INTO auth.roles (name, description, permissions) VALUES
  ('Staff', 'Daily work: enquiries, payments, bookings and operations', ARRAY[
    'dashboard.view','enquiries.view','enquiries.edit','enquiries.pay','customers.view','customers.edit',
    'bookings.view','bookings.edit','payments.view','payments.record','operations.view','operations.edit',
    'packages.view','vendors.view','vendors.edit','quotations.view','quotations.edit','notifications.view','reports.view',
    'visas.view','visas.edit','documents.view','documents.edit','commissions.view'])
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS auth.users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text        NOT NULL,
  email         citext      NOT NULL UNIQUE,
  password_hash text        NOT NULL,
  role_id       bigint      NOT NULL REFERENCES auth.roles(id) ON DELETE RESTRICT,
  active        boolean     NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Upgrade from the first version, which had a fixed admin/staff "role" column.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'role') THEN
    ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS role_id bigint REFERENCES auth.roles(id) ON DELETE RESTRICT;
    UPDATE auth.users u SET role_id = r.id FROM auth.roles r
     WHERE u.role_id IS NULL AND r.name = CASE u.role WHEN 'admin' THEN 'Admin' ELSE 'Staff' END;
    ALTER TABLE auth.users ALTER COLUMN role_id SET NOT NULL;
    ALTER TABLE auth.users DROP COLUMN role;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS users_role_idx ON auth.users (role_id);

-- ---------- crm ----------
CREATE TABLE IF NOT EXISTS crm.customers (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name            text        NOT NULL,
  phone           text        NOT NULL,
  email           citext,
  nationality     text,
  passport_no     text,
  passport_expiry date,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_phone_uq ON crm.customers (phone);

CREATE TABLE IF NOT EXISTS crm.enquiries (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id    bigint      NOT NULL REFERENCES crm.customers(id) ON DELETE RESTRICT,
  destination    text        NOT NULL,
  travel_date    date,
  pax            integer     NOT NULL DEFAULT 1 CHECK (pax > 0),
  source         text        NOT NULL DEFAULT 'phone' CHECK (source IN ('phone','whatsapp','walk_in','website','referral','other')),
  budget         numeric(12,2),
  notes          text,
  -- new -> follow_up -> confirmed -> booked, or cancelled. "booked" is set when a payment creates the booking.
  status         text        NOT NULL DEFAULT 'new' CHECK (status IN ('new','follow_up','confirmed','booked','cancelled')),
  assigned_to    bigint      REFERENCES auth.users(id) ON DELETE SET NULL,
  follow_up_date date,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
-- Upgrade: the first version used paid/lost. Paid becomes booked, lost becomes cancelled.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'enquiries_status_check'
              AND conrelid = 'crm.enquiries'::regclass AND pg_get_constraintdef(oid) LIKE '%paid%') THEN
    ALTER TABLE crm.enquiries DROP CONSTRAINT enquiries_status_check;
    UPDATE crm.enquiries SET status = CASE status WHEN 'paid' THEN 'booked' WHEN 'lost' THEN 'cancelled' END
     WHERE status IN ('paid','lost');
    ALTER TABLE crm.enquiries ADD CONSTRAINT enquiries_status_check
      CHECK (status IN ('new','follow_up','confirmed','booked','cancelled'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS enquiries_status_idx   ON crm.enquiries (status, created_at DESC);
CREATE INDEX IF NOT EXISTS enquiries_followup_idx ON crm.enquiries (follow_up_date) WHERE status = 'follow_up';
CREATE INDEX IF NOT EXISTS enquiries_customer_idx ON crm.enquiries (customer_id);

-- Optional step: only used when a customer asks for a quote.
CREATE TABLE IF NOT EXISTS crm.quotations (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  enquiry_id  bigint        NOT NULL REFERENCES crm.enquiries(id) ON DELETE CASCADE,
  title       text          NOT NULL,
  amount      numeric(12,2) NOT NULL CHECK (amount >= 0),
  details     text,
  status      text          NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','approved','rejected')),
  created_by  bigint        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quotations_enquiry_idx ON crm.quotations (enquiry_id);

-- ---------- ops ----------
CREATE TABLE IF NOT EXISTS ops.packages (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text          NOT NULL,
  destination text          NOT NULL,
  days        integer       NOT NULL DEFAULT 1 CHECK (days > 0),
  price       numeric(12,2) NOT NULL CHECK (price >= 0),
  cost        numeric(12,2) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  description text,
  active      boolean       NOT NULL DEFAULT true,
  created_at  timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops.vendors (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text        NOT NULL,
  type       text        NOT NULL CHECK (type IN ('hotel','airline','transport','visa','guide','other')),
  contact    text,
  phone      text,
  email      citext,
  notes      text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ops.bookings (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  enquiry_id   bigint        UNIQUE REFERENCES crm.enquiries(id) ON DELETE SET NULL,
  customer_id  bigint        NOT NULL REFERENCES crm.customers(id) ON DELETE RESTRICT,
  package_id   bigint        REFERENCES ops.packages(id) ON DELETE SET NULL,
  destination  text          NOT NULL,
  start_date   date          NOT NULL,
  end_date     date,
  pax          integer       NOT NULL DEFAULT 1 CHECK (pax > 0),
  total_amount numeric(12,2) NOT NULL CHECK (total_amount >= 0),
  status       text          NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','completed','cancelled')),
  notes        text,
  created_by   bigint        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at   timestamptz   NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS bookings_start_idx    ON ops.bookings (start_date);
CREATE INDEX IF NOT EXISTS bookings_customer_idx ON ops.bookings (customer_id);

CREATE TABLE IF NOT EXISTS ops.operations (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  bigint      REFERENCES ops.bookings(id) ON DELETE CASCADE,
  op_date     date        NOT NULL,
  op_time     time,
  type        text        NOT NULL CHECK (type IN ('pickup','departure','arrival','hotel','visa','other')),
  title       text        NOT NULL,
  vendor_id   bigint      REFERENCES ops.vendors(id) ON DELETE SET NULL,
  assigned_to bigint      REFERENCES auth.users(id) ON DELETE SET NULL,
  status      text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done')),
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS operations_date_idx ON ops.operations (op_date, op_time);

-- ---------- finance ----------
CREATE TABLE IF NOT EXISTS finance.payments (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  bigint        NOT NULL REFERENCES ops.bookings(id) ON DELETE RESTRICT,
  amount      numeric(12,2) NOT NULL CHECK (amount > 0),
  method      text          NOT NULL CHECK (method IN ('cash','card','bank_transfer','online','other')),
  reference   text,
  paid_at     timestamptz   NOT NULL DEFAULT now(),
  received_by bigint        REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS payments_booking_idx ON finance.payments (booking_id);
CREATE INDEX IF NOT EXISTS payments_paid_at_idx ON finance.payments (paid_at DESC);

-- ---------- notify ----------
-- notify.settings and notify.log are from v1 and no longer used: WhatsApp/email now run in n8n
-- (database travels_automation). Kept so existing data is not lost.
CREATE TABLE IF NOT EXISTS notify.settings (
  event      text    PRIMARY KEY,
  enabled    boolean NOT NULL DEFAULT true,
  template   text    NOT NULL
);

CREATE TABLE IF NOT EXISTS notify.log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event       text        NOT NULL,
  channel     text        NOT NULL CHECK (channel IN ('whatsapp','email')),
  recipient   text        NOT NULL,
  message     text        NOT NULL,
  status      text        NOT NULL CHECK (status IN ('sent','failed','skipped')),
  error       text,
  ref_type    text,
  ref_id      bigint,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS log_created_idx ON notify.log (created_at DESC);
-- Prevents the reminder job from sending the same reminder twice.
CREATE UNIQUE INDEX IF NOT EXISTS log_once_idx ON notify.log (event, ref_type, ref_id, channel)
  WHERE event IN ('trip_reminder','passport_expiry') AND status = 'sent';

INSERT INTO notify.settings (event, enabled, template) VALUES
  ('enquiry_received', true, 'Hi {name}, thank you for your enquiry about {destination}. Our team will contact you shortly.'),
  ('payment_received', true, 'Hi {name}, we received your payment of {amount}. Your {destination} trip on {date} is confirmed. Booking #{booking}.'),
  ('trip_reminder',    true, 'Hi {name}, a reminder that your {destination} trip starts on {date}. Have a great journey!'),
  ('passport_expiry',  true, 'Hi {name}, your passport expires on {date}. Please renew it before your next trip.')
ON CONFLICT (event) DO NOTHING;

-- ---------- integrations ----------
-- API keys for other systems. Only a SHA-256 hash of the key is stored;
-- the full key is shown once when it is created.
CREATE TABLE IF NOT EXISTS auth.api_keys (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         text        NOT NULL,
  key_prefix   text        NOT NULL,
  key_hash     text        NOT NULL UNIQUE,
  -- read: read data, write: read and change data, form: only create website enquiries
  scope        text        NOT NULL DEFAULT 'read' CHECK (scope IN ('read','write','form')),
  created_by   bigint      REFERENCES auth.users(id) ON DELETE SET NULL,
  last_used_at timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Outgoing webhooks: other apps are told when something happens here.
CREATE TABLE IF NOT EXISTS notify.webhooks (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text        NOT NULL,
  url         text        NOT NULL CHECK (url ~ '^https?://'),
  secret      text        NOT NULL,
  events      text[]      NOT NULL,
  active      boolean     NOT NULL DEFAULT true,
  last_status text,
  last_error  text,
  last_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- App-wide connection settings edited from the Integrations page
-- (for example the WhatsApp/email notification webhook).
CREATE TABLE IF NOT EXISTS notify.config (
  key        text PRIMARY KEY,
  value      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- visas, documents, expenses, commissions, activity log ----------
CREATE TABLE IF NOT EXISTS crm.visas (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id  bigint        NOT NULL REFERENCES crm.customers(id) ON DELETE RESTRICT,
  booking_id   bigint        REFERENCES ops.bookings(id) ON DELETE SET NULL,
  traveller    text          NOT NULL,
  country      text          NOT NULL,
  visa_type    text          NOT NULL DEFAULT 'tourist',
  status       text          NOT NULL DEFAULT 'documents_pending'
               CHECK (status IN ('documents_pending','submitted','approved','rejected','cancelled')),
  applied_on   date,
  decision_on  date,
  visa_no      text,
  valid_from   date,
  valid_until  date,
  fee          numeric(12,2) CHECK (fee >= 0),
  notes        text,
  assigned_to  bigint        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at   timestamptz   NOT NULL DEFAULT now(),
  updated_at   timestamptz   NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
);
CREATE INDEX IF NOT EXISTS visas_customer_idx ON crm.visas (customer_id);
CREATE INDEX IF NOT EXISTS visas_status_idx   ON crm.visas (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS visas_expiry_idx   ON crm.visas (valid_until) WHERE status = 'approved';

-- Uploaded files. The file bytes live in a separate table so lists never load them.
CREATE TABLE IF NOT EXISTS crm.documents (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint      NOT NULL REFERENCES crm.customers(id) ON DELETE CASCADE,
  booking_id  bigint      REFERENCES ops.bookings(id) ON DELETE SET NULL,
  kind        text        NOT NULL CHECK (kind IN ('passport','visa','ticket','hotel_voucher','id_card','photo','other')),
  title       text        NOT NULL,
  file_name   text        NOT NULL,
  mime        text        NOT NULL,
  size_bytes  integer     NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 8388608),
  uploaded_by bigint      REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS documents_customer_idx ON crm.documents (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS documents_booking_idx  ON crm.documents (booking_id);
CREATE TABLE IF NOT EXISTS crm.document_files (
  document_id bigint PRIMARY KEY REFERENCES crm.documents(id) ON DELETE CASCADE,
  data        bytea  NOT NULL
);

-- Costs paid to vendors for a booking. Profit = booking total - expenses.
CREATE TABLE IF NOT EXISTS finance.expenses (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  bigint        NOT NULL REFERENCES ops.bookings(id) ON DELETE CASCADE,
  vendor_id   bigint        REFERENCES ops.vendors(id) ON DELETE SET NULL,
  category    text          NOT NULL CHECK (category IN ('flight','hotel','transport','visa','tour','insurance','other')),
  description text,
  amount      numeric(12,2) NOT NULL CHECK (amount > 0),
  paid        boolean       NOT NULL DEFAULT false,
  paid_on     date,
  created_by  bigint        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expenses_booking_idx ON finance.expenses (booking_id);

-- Staff commission rate (percent) and monthly sales targets.
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS commission_rate numeric(5,2) NOT NULL DEFAULT 0
  CHECK (commission_rate >= 0 AND commission_rate <= 100);
CREATE TABLE IF NOT EXISTS finance.staff_targets (
  user_id       bigint        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  month         date          NOT NULL CHECK (extract(day FROM month) = 1),
  target_amount numeric(12,2) NOT NULL CHECK (target_amount >= 0),
  PRIMARY KEY (user_id, month)
);

-- Activity log: who changed what.
CREATE SCHEMA IF NOT EXISTS audit;
CREATE TABLE IF NOT EXISTS audit.log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT now(),
  user_id    bigint      REFERENCES auth.users(id) ON DELETE SET NULL,
  actor      text        NOT NULL,
  action     text        NOT NULL,
  entity     text        NOT NULL,
  entity_id  bigint,
  summary    text        NOT NULL,
  details    jsonb
);
CREATE INDEX IF NOT EXISTS audit_at_idx     ON audit.log (at DESC);
CREATE INDEX IF NOT EXISTS audit_entity_idx ON audit.log (entity, entity_id);
CREATE INDEX IF NOT EXISTS audit_user_idx   ON audit.log (user_id, at DESC);

-- One-time upgrade: give the existing Staff role the new day-to-day permissions.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM notify.config WHERE key = 'upgrade_perms_v3') THEN
    UPDATE auth.roles SET permissions = (
      SELECT array_agg(DISTINCT p) FROM unnest(permissions || ARRAY['visas.view','visas.edit','documents.view','documents.edit','commissions.view']) p)
     WHERE name = 'Staff' AND NOT is_system;
    INSERT INTO notify.config (key, value) VALUES ('upgrade_perms_v3', 'done');
  END IF;
END $$;

-- ---------- accounts: office (general) expenses ----------
-- Business costs not tied to one booking: rent, salaries, bills, marketing...
-- Vendor costs for a booking stay in finance.expenses.
CREATE TABLE IF NOT EXISTS finance.office_expenses (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  spent_on    date          NOT NULL,
  category    text          NOT NULL CHECK (category IN ('rent','salary','utilities','marketing','office','transport','bank_fees','government','tax','other')),
  payee       text,
  description text,
  amount      numeric(12,2) NOT NULL CHECK (amount > 0),
  due_on      date,
  paid        boolean       NOT NULL DEFAULT false,
  paid_on     date,
  method      text          CHECK (method IN ('cash','card','bank_transfer','online','other')),
  reference   text,
  created_by  bigint        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz   NOT NULL DEFAULT now(),
  CHECK (paid = (paid_on IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS office_expenses_spent_idx ON finance.office_expenses (spent_on DESC);
CREATE INDEX IF NOT EXISTS office_expenses_unpaid_idx ON finance.office_expenses (due_on) WHERE NOT paid;
CREATE INDEX IF NOT EXISTS expenses_unpaid_idx ON finance.expenses (booking_id) WHERE NOT paid;

-- ---------- v5: corrections, refunds, travellers, one money definition ----------
-- Payments can be refunds (money back to the customer) and can be voided (a wrong
-- entry). Nothing is deleted, so the history and the activity log stay complete.
ALTER TABLE finance.payments ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'payment';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_kind_check') THEN
    ALTER TABLE finance.payments ADD CONSTRAINT payments_kind_check CHECK (kind IN ('payment','refund'));
  END IF;
END $$;
ALTER TABLE finance.payments ADD COLUMN IF NOT EXISTS voided_at   timestamptz;
ALTER TABLE finance.payments ADD COLUMN IF NOT EXISTS voided_by   bigint REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE finance.payments ADD COLUMN IF NOT EXISTS void_reason text;

-- The person travelling when it is not the customer who owns the phone number
-- (for example a family member using the father's phone).
ALTER TABLE crm.enquiries ADD COLUMN IF NOT EXISTS traveller_name text;
ALTER TABLE ops.bookings  ADD COLUMN IF NOT EXISTS traveller_name text;
ALTER TABLE ops.bookings  ADD COLUMN IF NOT EXISTS cancelled_at  timestamptz;
ALTER TABLE ops.bookings  ADD COLUMN IF NOT EXISTS cancel_reason text;
-- The invoice keeps the date it was first issued, not the day it is downloaded.
ALTER TABLE ops.bookings  ADD COLUMN IF NOT EXISTS invoice_date  date;
UPDATE ops.bookings SET invoice_date = (created_at AT TIME ZONE 'Asia/Qatar')::date WHERE invoice_date IS NULL;
ALTER TABLE ops.bookings  ALTER COLUMN invoice_date SET DEFAULT current_date;

-- Vendor costs billed in another currency: the original amount and rate are kept,
-- and amount is always in the business currency.
ALTER TABLE finance.expenses ADD COLUMN IF NOT EXISTS currency    text;
ALTER TABLE finance.expenses ADD COLUMN IF NOT EXISTS orig_amount numeric(12,2);
ALTER TABLE finance.expenses ADD COLUMN IF NOT EXISTS fx_rate     numeric(12,6);

-- Admin gets the new permission (Admin always has every permission).
UPDATE auth.roles SET permissions = (SELECT array_agg(DISTINCT p) FROM unnest(permissions || ARRAY['bookings.manage']) p)
 WHERE is_system AND NOT ('bookings.manage' = ANY(permissions));

-- Money that counts: payments are +, refunds are -, voided entries are left out.
CREATE OR REPLACE VIEW finance.money AS
  SELECT id, booking_id, CASE WHEN kind = 'refund' THEN -amount ELSE amount END AS amount,
         kind, method, reference, paid_at, received_by
    FROM finance.payments WHERE voided_at IS NULL;

-- One definition of a booking's money, used by every page and report:
--   sale    = the trip price; for a cancelled trip, the money we kept (paid - refunded)
--   cost    = all vendor costs, also for cancelled trips (money we lost)
--   profit  = sale - cost
--   balance = what the customer still owes (0 for a cancelled trip)
CREATE OR REPLACE VIEW ops.booking_money AS
  SELECT b.id, b.customer_id, b.status, b.start_date, b.created_at, b.total_amount,
         coalesce(m.paid, 0)       AS paid,
         coalesce(m.refunded, 0)   AS refunded,
         m.last_paid,
         coalesce(e.cost, 0)       AS cost,
         coalesce(e.cost_paid, 0)  AS cost_paid,
         coalesce(e.items, 0)::int AS cost_items,
         CASE WHEN b.status = 'cancelled' THEN coalesce(m.paid, 0) ELSE b.total_amount END AS sale,
         CASE WHEN b.status = 'cancelled' THEN coalesce(m.paid, 0) ELSE b.total_amount END - coalesce(e.cost, 0) AS profit,
         CASE WHEN b.status = 'cancelled' THEN 0 ELSE b.total_amount - coalesce(m.paid, 0) END AS balance
    FROM ops.bookings b
    LEFT JOIN (SELECT booking_id, sum(amount) AS paid, coalesce(-sum(amount) FILTER (WHERE kind = 'refund'), 0) AS refunded,
                      max(paid_at) FILTER (WHERE kind = 'payment')::date AS last_paid
                 FROM finance.money GROUP BY booking_id) m ON m.booking_id = b.id
    LEFT JOIN (SELECT booking_id, sum(amount) AS cost, sum(amount) FILTER (WHERE paid) AS cost_paid, count(*) AS items
                 FROM finance.expenses GROUP BY booking_id) e ON e.booking_id = b.id;

-- Phone numbers: 8-digit Qatar numbers get +974, 00 becomes +.
UPDATE crm.customers c SET phone = '+' || substr(c.phone, 3)
 WHERE c.phone ~ '^00[0-9]{6,18}$' AND NOT EXISTS (SELECT 1 FROM crm.customers x WHERE x.phone = '+' || substr(c.phone, 3));
UPDATE crm.customers c SET phone = '+974' || c.phone
 WHERE c.phone ~ '^[3-7][0-9]{7}$' AND NOT EXISTS (SELECT 1 FROM crm.customers x WHERE x.phone = '+974' || c.phone);

-- ---------- v6: notes and activity timeline ----------
-- Short notes and call/WhatsApp logs on a customer, optionally tied to a lead or a trip.
-- The customer page shows all of them; a lead or trip page shows its own.
CREATE TABLE IF NOT EXISTS crm.notes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint      NOT NULL REFERENCES crm.customers(id) ON DELETE CASCADE,
  enquiry_id  bigint      REFERENCES crm.enquiries(id) ON DELETE SET NULL,
  booking_id  bigint      REFERENCES ops.bookings(id) ON DELETE SET NULL,
  kind        text        NOT NULL DEFAULT 'note' CHECK (kind IN ('note','call','whatsapp','email','meeting')),
  body        text        NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  created_by  bigint      REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notes_customer_idx ON crm.notes (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notes_enquiry_idx  ON crm.notes (enquiry_id) WHERE enquiry_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS notes_booking_idx  ON crm.notes (booking_id) WHERE booking_id IS NOT NULL;
