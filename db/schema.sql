-- Travels CRM database schema (PostgreSQL 14+)
-- Tables are grouped into schemas by business area.
--   auth    : staff accounts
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
CREATE TABLE IF NOT EXISTS auth.users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text        NOT NULL,
  email         citext      NOT NULL UNIQUE,
  password_hash text        NOT NULL,
  role          text        NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','staff')),
  active        boolean     NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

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
  status         text        NOT NULL DEFAULT 'new' CHECK (status IN ('new','follow_up','paid','lost')),
  assigned_to    bigint      REFERENCES auth.users(id) ON DELETE SET NULL,
  follow_up_date date,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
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
