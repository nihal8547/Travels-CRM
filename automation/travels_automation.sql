-- travels_automation: the database used only by the Travels n8n workflows.
-- It holds a copy of what the WhatsApp/email automations need (contacts, trips),
-- the message queue, the send log, templates and settings.
-- Safe to run again: every statement is idempotent.
-- Apply: psql "postgresql://.../travels_automation" -f automation/travels_automation.sql

CREATE SCHEMA IF NOT EXISTS auto;

-- ---------- tables ----------
CREATE TABLE IF NOT EXISTS auto.settings (
  key        text PRIMARY KEY,
  value      text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auto.contacts (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  crm_customer_id bigint      NOT NULL UNIQUE,
  name            text        NOT NULL,
  phone           text,
  email           text,
  passport_expiry date,
  opted_out       boolean     NOT NULL DEFAULT false,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auto.trips (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  crm_booking_id bigint        NOT NULL UNIQUE,
  contact_id     bigint        NOT NULL REFERENCES auto.contacts(id) ON DELETE CASCADE,
  destination    text          NOT NULL,
  start_date     date          NOT NULL,
  end_date       date,
  pickup_at      timestamptz,
  pax            integer       NOT NULL DEFAULT 1,
  total          numeric(12,2) NOT NULL DEFAULT 0,
  paid           numeric(12,2) NOT NULL DEFAULT 0,
  status         text          NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','completed','cancelled')),
  updated_at     timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trips_start_idx ON auto.trips (start_date);

-- anchor: when the message is due. instant = on the event; start/end = trip dates;
-- pickup = pickup time; passport = passport expiry date; digest/alert = built by a job.
CREATE TABLE IF NOT EXISTS auto.templates (
  key           text PRIMARY KEY,
  audience      text    NOT NULL CHECK (audience IN ('traveller','staff')),
  enabled       boolean NOT NULL DEFAULT true,
  title         text    NOT NULL,
  subject       text    NOT NULL DEFAULT '',
  body          text    NOT NULL,
  anchor        text    NOT NULL CHECK (anchor IN ('instant','start','end','pickup','passport','job')),
  day_offset    integer NOT NULL DEFAULT 0,
  at_time       time,
  minute_offset integer NOT NULL DEFAULT 0,
  quiet_exempt  boolean NOT NULL DEFAULT false,
  sort          integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS auto.messages (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dedupe_key    text        NOT NULL UNIQUE,
  template_key  text        NOT NULL REFERENCES auto.templates(key),
  channel       text        NOT NULL CHECK (channel IN ('whatsapp','email')),
  contact_id    bigint      REFERENCES auto.contacts(id) ON DELETE CASCADE,
  trip_id       bigint      REFERENCES auto.trips(id) ON DELETE CASCADE,
  to_addr       text,        -- set for staff messages; travellers use the contact's current phone/email
  body_override text,
  vars          jsonb       NOT NULL DEFAULT '{}'::jsonb,
  send_at       timestamptz NOT NULL,
  status        text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','sent','failed','cancelled','skipped')),
  attempts      integer     NOT NULL DEFAULT 0,
  last_error    text,
  provider_id   text,
  locked_at     timestamptz,
  sent_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_due_idx  ON auto.messages (send_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS messages_trip_idx ON auto.messages (trip_id);
CREATE INDEX IF NOT EXISTS messages_created_idx ON auto.messages (created_at DESC);

-- Attachment (the invoice PDF, base64). Cleared once the message is sent.
ALTER TABLE auto.messages ADD COLUMN IF NOT EXISTS media_b64 text;
ALTER TABLE auto.messages ADD COLUMN IF NOT EXISTS media_name text;

CREATE TABLE IF NOT EXISTS auto.send_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id  bigint REFERENCES auto.messages(id) ON DELETE SET NULL,
  channel     text   NOT NULL,
  to_addr     text   NOT NULL,
  body        text   NOT NULL,
  ok          boolean NOT NULL,
  provider_id text,
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS send_log_created_idx ON auto.send_log (created_at DESC);

CREATE TABLE IF NOT EXISTS auto.events (
  event_id    text PRIMARY KEY,
  type        text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  payload     jsonb NOT NULL
);

-- ---------- defaults ----------
INSERT INTO auto.settings (key, value) VALUES
  ('company_name', 'Travels'),
  ('wa_instance', 'travels-crm'),
  ('staff_whatsapp', ''),           -- comma separated numbers
  ('alert_email', ''),              -- comma separated addresses
  ('emergency_phone', ''),
  ('default_country_code', '974'),
  ('currency', 'QAR'),
  ('timezone', 'Asia/Qatar'),
  ('quiet_start', '21:00'),
  ('quiet_end', '08:00'),
  ('email_from', ''),               -- sender address for emails (your SMTP mailbox)
  ('email_alerts_enabled', 'true'), -- staff alerts and daily report also go to alert_email
  ('traveller_email_enabled', 'false'), -- also email travellers (when they have an email)
  ('crm_url', ''),                  -- set by the CRM settings page; used by the nightly sync
  ('wa_state', 'unknown'),
  ('wa_state_since', '')
ON CONFLICT (key) DO NOTHING;

INSERT INTO auto.templates (key, audience, title, subject, body, anchor, day_offset, at_time, minute_offset, quiet_exempt, sort) VALUES
  ('enquiry_thanks', 'traveller', 'Thank you for your enquiry', 'Thank you for your enquiry',
   E'Hi {name}, thank you for your enquiry about {destination}. Our team will contact you shortly.\n\n- {company}', 'instant', 0, NULL, 0, false, 10),
  ('booking_confirmed', 'traveller', 'Booking confirmed', 'Your trip is confirmed',
   E'Hi {name}, your {destination} trip on {date} is confirmed. Booking #{booking}.\nTotal: {total} | Paid: {paid} | Balance: {balance}{invoice_line}\n\nThank you for choosing {company}.', 'instant', 0, NULL, 0, false, 20),
  ('invoice', 'traveller', 'Invoice (sent from the booking page)', 'Your invoice',
   E'Hi {name}, here is your invoice for the {destination} trip on {date} (Booking #{booking}).\nTotal: {total} | Paid: {paid} | Balance: {balance}\n\n- {company}', 'instant', 0, NULL, 0, false, 25),
  ('trip_7d', 'traveller', 'Trip in 7 days (documents)', 'Your trip is one week away',
   E'Hi {name}, your {destination} trip starts on {date}, one week from now.\nPlease keep ready: passport, visa, tickets and ID. Reply here if you need any help.\n\n- {company}', 'start', -7, '10:00', 0, false, 30),
  ('balance_due', 'traveller', 'Balance reminder', 'Balance due for your trip',
   E'Hi {name}, a friendly reminder that {balance} is still due for your {destination} trip on {date}. Please complete the payment before travel.\n\n- {company}', 'start', -5, '11:00', 0, false, 40),
  ('trip_2d', 'traveller', 'Trip in 2 days', 'Your trip is in 2 days',
   E'Hi {name}, your {destination} trip starts on {date}, in 2 days. Have everything ready!\n\n- {company}', 'start', -2, '10:00', 0, false, 50),
  ('trip_1d', 'traveller', 'Trip tomorrow', 'Your trip is tomorrow',
   E'Hi {name}, your {destination} trip is tomorrow ({date}).{pickup_line}\nFor any help call {emergency}.\n\n- {company}', 'start', -1, '18:00', 0, false, 60),
  ('travel_day', 'traveller', 'Travel day', 'Have a safe journey',
   E'Good morning {name}! Today is your {destination} trip. Have a safe and happy journey.\nEmergency contact: {emergency}\n\n- {company}', 'start', 0, '08:00', 0, true, 70),
  ('pickup_2h', 'traveller', 'Pickup in 2 hours', 'Pickup reminder',
   E'Hi {name}, your pickup is at {pickup_time} today. Please be ready.\nEmergency contact: {emergency}', 'pickup', 0, NULL, -120, true, 80),
  ('welcome_back', 'traveller', 'Welcome back', 'Welcome back',
   E'Welcome back {name}! We hope you enjoyed {destination}. We would love to hear your feedback, just reply to this message.\n\n- {company}', 'end', 1, '11:00', 0, false, 90),
  ('passport_expiry', 'traveller', 'Passport expiry warning', 'Your passport expires soon',
   E'Hi {name}, your passport expires on {passport_expiry}. Please renew it before your next trip.\n\n- {company}', 'passport', -60, '10:00', 0, false, 100),
  ('trip_changed', 'traveller', 'Trip date changed', 'Your trip dates changed',
   E'Hi {name}, your {destination} trip has been updated. New date: {date}.{pickup_line}\n\n- {company}', 'instant', 0, NULL, 0, false, 110),
  ('booking_cancelled', 'traveller', 'Booking cancelled', 'Your booking was cancelled',
   E'Hi {name}, your {destination} booking #{booking} for {date} has been cancelled. Please contact us if you have any questions.\n\n- {company}', 'instant', 0, NULL, 0, false, 120),
  ('staff_new_enquiry', 'staff', 'Staff: new enquiry', 'New enquiry',
   E'New enquiry: {name} ({phone}) for {destination}.{notes_line}', 'instant', 0, NULL, 0, true, 200),
  ('staff_daily_digest', 'staff', 'Staff: daily report', 'Daily travel report',
   E'{digest}', 'job', 0, '08:00', 0, true, 210),
  ('staff_send_failed', 'staff', 'Staff: message failed', 'A message failed',
   E'A message could not be sent after 3 tries.\nTo: {name} ({to})\nMessage: {failed_title}\nError: {error}', 'job', 0, NULL, 0, true, 220)
ON CONFLICT (key) DO NOTHING;
-- Older databases: add the invoice line to the confirmation if its text was never edited.
UPDATE auto.templates SET body = E'Hi {name}, your {destination} trip on {date} is confirmed. Booking #{booking}.\nTotal: {total} | Paid: {paid} | Balance: {balance}{invoice_line}\n\nThank you for choosing {company}.'
 WHERE key = 'booking_confirmed' AND body = E'Hi {name}, your {destination} trip on {date} is confirmed. Booking #{booking}.\nTotal: {total} | Paid: {paid} | Balance: {balance}\n\nThank you for choosing {company}.';

-- ---------- helpers ----------
CREATE OR REPLACE FUNCTION auto.setting(k text) RETURNS text
LANGUAGE sql STABLE AS $$ SELECT coalesce((SELECT value FROM auto.settings WHERE key = k), '') $$;

-- Digits only, international format without "+" (what Evolution API expects).
CREATE OR REPLACE FUNCTION auto.norm_phone(p text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
        cc text := auto.setting('default_country_code');
BEGIN
  IF d = '' THEN RETURN NULL; END IF;
  IF left(d, 2) = '00' THEN d := substr(d, 3);
  ELSIF left(d, 1) = '0' AND cc <> '' THEN d := cc || substr(d, 2);
  ELSIF length(d) <= 9 AND cc <> '' THEN d := cc || d;
  END IF;
  IF length(d) < 8 OR length(d) > 15 THEN RETURN NULL; END IF;
  RETURN d;
END $$;

CREATE OR REPLACE FUNCTION auto.local_ts(d date, t time) RETURNS timestamptz
LANGUAGE sql STABLE AS $$ SELECT (d + t) AT TIME ZONE auto.setting('timezone') $$;

-- Moves a send time out of quiet hours (to the next quiet_end), unless exempt.
CREATE OR REPLACE FUNCTION auto.apply_quiet(ts timestamptz, exempt boolean) RETURNS timestamptz
LANGUAGE plpgsql STABLE AS $$
DECLARE tz text := auto.setting('timezone');
        qs time := nullif(auto.setting('quiet_start'), '')::time;
        qe time := nullif(auto.setting('quiet_end'), '')::time;
        lt timestamp := ts AT TIME ZONE tz;
BEGIN
  IF exempt OR qs IS NULL OR qe IS NULL THEN RETURN ts; END IF;
  IF lt::time >= qs THEN RETURN ((lt::date + 1) + qe) AT TIME ZONE tz; END IF;
  IF lt::time < qe THEN RETURN (lt::date + qe) AT TIME ZONE tz; END IF;
  RETURN ts;
END $$;

CREATE OR REPLACE FUNCTION auto.fmt_money(n numeric) RETURNS text
LANGUAGE sql STABLE AS $$ SELECT auto.setting('currency') || ' ' || rtrim(rtrim(to_char(coalesce(n, 0), 'FM999,999,999,990.00'), '0'), '.') $$;

CREATE OR REPLACE FUNCTION auto.fmt_date(d date) RETURNS text
LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN d IS NULL THEN '' ELSE to_char(d, 'DD Mon YYYY') END $$;

CREATE OR REPLACE FUNCTION auto.render(body text, vars jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE r record; out text := body;
BEGIN
  FOR r IN SELECT key, value FROM jsonb_each_text(vars) LOOP
    out := replace(out, '{' || r.key || '}', coalesce(r.value, ''));
  END LOOP;
  RETURN regexp_replace(out, '\{[a-z_]+\}', '', 'g');
END $$;

-- Queues one message per channel for a traveller. Updates a pending/cancelled row with
-- the same key (e.g. new time), never touches a row that was already sent.
CREATE OR REPLACE FUNCTION auto.queue_traveller(tpl text, c_id bigint, t_id bigint, at timestamptz, key text, v jsonb DEFAULT '{}')
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE c auto.contacts; tp auto.templates; n integer := 0; ch text; final_at timestamptz;
BEGIN
  SELECT * INTO tp FROM auto.templates WHERE templates.key = tpl;
  SELECT * INTO c FROM auto.contacts WHERE id = c_id;
  IF tp.key IS NULL OR NOT tp.enabled OR c.id IS NULL OR c.opted_out THEN RETURN 0; END IF;
  final_at := auto.apply_quiet(greatest(at, now()), tp.quiet_exempt);
  FOREACH ch IN ARRAY ARRAY['whatsapp','email'] LOOP
    CONTINUE WHEN ch = 'whatsapp' AND c.phone IS NULL;
    CONTINUE WHEN ch = 'email' AND (c.email IS NULL OR auto.setting('traveller_email_enabled') <> 'true');
    INSERT INTO auto.messages (dedupe_key, template_key, channel, contact_id, trip_id, vars, send_at)
    VALUES (key || ':' || ch, tpl, ch, c_id, t_id, v, final_at)
    ON CONFLICT (dedupe_key) DO UPDATE SET send_at = excluded.send_at, vars = excluded.vars, status = 'pending', last_error = NULL
      WHERE auto.messages.status IN ('pending','cancelled');
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- Queues a staff message to every staff WhatsApp number and, if enabled, the alert emails.
CREATE OR REPLACE FUNCTION auto.queue_staff(tpl text, key text, v jsonb DEFAULT '{}', override text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE tp auto.templates; n integer := 0; addr text; num text;
BEGIN
  SELECT * INTO tp FROM auto.templates WHERE templates.key = tpl;
  IF tp.key IS NULL OR NOT tp.enabled THEN RETURN 0; END IF;
  FOR addr IN SELECT DISTINCT trim(x) FROM unnest(string_to_array(auto.setting('staff_whatsapp'), ',')) x WHERE trim(x) <> '' LOOP
    num := auto.norm_phone(addr);
    CONTINUE WHEN num IS NULL;
    INSERT INTO auto.messages (dedupe_key, template_key, channel, to_addr, vars, body_override, send_at)
    VALUES (key || ':wa:' || num, tpl, 'whatsapp', num, v, override, now()) ON CONFLICT (dedupe_key) DO NOTHING;
    n := n + 1;
  END LOOP;
  IF auto.setting('email_alerts_enabled') = 'true' THEN
    FOR addr IN SELECT DISTINCT lower(trim(x)) FROM unnest(string_to_array(auto.setting('alert_email'), ',')) x WHERE trim(x) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' LOOP
      INSERT INTO auto.messages (dedupe_key, template_key, channel, to_addr, vars, body_override, send_at)
      VALUES (key || ':em:' || addr, tpl, 'email', addr, v, override, now()) ON CONFLICT (dedupe_key) DO NOTHING;
      n := n + 1;
    END LOOP;
  END IF;
  RETURN n;
END $$;

-- (Re)builds the dated reminders of one trip. Pending reminders that no longer fit
-- (date changed, trip cancelled) are cancelled; sent ones are never repeated.
CREATE OR REPLACE FUNCTION auto.rebuild_trip(t_id bigint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE t auto.trips; tp auto.templates; at timestamptz; n integer := 0; key text;
BEGIN
  SELECT * INTO t FROM auto.trips WHERE id = t_id;
  IF t.id IS NULL THEN RETURN 0; END IF;
  UPDATE auto.messages m SET status = 'cancelled'
   WHERE m.trip_id = t_id AND m.status = 'pending'
     AND m.template_key IN (SELECT k.key FROM auto.templates k WHERE k.anchor IN ('start','end','pickup'));
  IF t.status <> 'confirmed' THEN RETURN 0; END IF;
  FOR tp IN SELECT * FROM auto.templates WHERE anchor IN ('start','end','pickup') AND enabled AND audience = 'traveller' LOOP
    at := NULL;
    IF tp.anchor = 'start' THEN
      at := auto.local_ts(t.start_date + tp.day_offset, tp.at_time);
      key := 'trip:' || t.id || ':' || tp.key || ':' || t.start_date;
      IF tp.key = 'travel_day' AND t.pickup_at IS NOT NULL AND t.pickup_at - interval '3 hours' < at THEN
        at := t.pickup_at - interval '3 hours';
        -- Very early pickup: skip the morning message; the evening-before and pickup reminders cover it.
        CONTINUE WHEN at < auto.local_ts(t.start_date, '05:00');
      END IF;
      CONTINUE WHEN tp.key = 'balance_due' AND t.total - t.paid <= 0;
    ELSIF tp.anchor = 'end' THEN
      CONTINUE WHEN t.end_date IS NULL;
      at := auto.local_ts(t.end_date + tp.day_offset, tp.at_time);
      key := 'trip:' || t.id || ':' || tp.key || ':' || t.end_date;
    ELSIF tp.anchor = 'pickup' THEN
      CONTINUE WHEN t.pickup_at IS NULL;
      at := t.pickup_at + make_interval(mins => tp.minute_offset);
      key := 'trip:' || t.id || ':' || tp.key || ':' || extract(epoch FROM t.pickup_at)::bigint;
    END IF;
    -- Skip reminders whose time has already passed (e.g. a 7-day reminder for a trip booked 3 days ahead).
    -- A small grace window lets a just-missed reminder still go out.
    CONTINUE WHEN at < now() - interval '30 minutes';
    CONTINUE WHEN tp.anchor = 'start' AND t.start_date < (now() AT TIME ZONE auto.setting('timezone'))::date;
    n := n + auto.queue_traveller(tp.key, t.contact_id, t.id, at, key);
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION auto.queue_passport(c_id bigint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE c auto.contacts; tp auto.templates; at timestamptz; today date := (now() AT TIME ZONE auto.setting('timezone'))::date;
BEGIN
  SELECT * INTO c FROM auto.contacts WHERE id = c_id;
  SELECT * INTO tp FROM auto.templates WHERE key = 'passport_expiry';
  IF c.passport_expiry IS NULL OR c.passport_expiry < today OR tp.key IS NULL THEN RETURN 0; END IF;
  at := auto.local_ts(c.passport_expiry + tp.day_offset, tp.at_time);
  RETURN auto.queue_traveller('passport_expiry', c.id, NULL, at, 'passport:' || c.id || ':' || c.passport_expiry);
END $$;

-- Entry point for every CRM event. Idempotent: the same event_id twice does nothing.
-- Payload: {event_id, type, customer:{id,name,phone,email,passport_expiry},
--           booking:{id,destination,start_date,end_date,pickup_at,pax,total,paid,status},
--           enquiry:{id,destination,notes}, payment:{amount}}
-- Puts the invoice PDF on a queued message (WhatsApp and email copies) that has not gone out yet.
CREATE OR REPLACE FUNCTION auto.attach_invoice(key text, inv jsonb) RETURNS void
LANGUAGE sql AS $$
  UPDATE auto.messages SET media_b64 = inv->>'base64', media_name = left(coalesce(nullif(inv->>'file_name', ''), 'invoice.pdf'), 100)
   WHERE dedupe_key IN (key || ':whatsapp', key || ':email') AND status = 'pending'
     AND inv->>'base64' IS NOT NULL AND length(inv->>'base64') <= 7000000;
$$;

CREATE OR REPLACE FUNCTION auto.ingest_event(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  ev text := p->>'event_id'; typ text := p->>'type';
  cu jsonb := p->'customer'; bk jsonb := p->'booking'; en jsonb := p->'enquiry';
  c_id bigint; t_id bigint; old auto.trips; t auto.trips; c auto.contacts;
  n integer := 0; v jsonb;
BEGIN
  IF ev IS NULL OR typ IS NULL OR typ NOT IN ('enquiry.created','payment.received','booking.created','booking.updated','booking.cancelled','customer.updated','invoice.send','sync') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid event');
  END IF;
  IF typ = 'invoice.send' AND p->'invoice'->>'base64' IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invoice missing');
  END IF;
  INSERT INTO auto.events (event_id, type, payload) VALUES (ev, typ, p - 'invoice') ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', true, 'duplicate', true); END IF;

  IF cu IS NOT NULL AND cu->>'id' IS NOT NULL THEN
    INSERT INTO auto.contacts (crm_customer_id, name, phone, email, passport_expiry)
    VALUES ((cu->>'id')::bigint, coalesce(nullif(cu->>'name', ''), 'Customer'), auto.norm_phone(cu->>'phone'),
            nullif(lower(trim(cu->>'email')), ''), nullif(cu->>'passport_expiry', '')::date)
    ON CONFLICT (crm_customer_id) DO UPDATE SET name = excluded.name, phone = excluded.phone, email = excluded.email,
      passport_expiry = excluded.passport_expiry, updated_at = now()
    RETURNING id INTO c_id;
    n := n + auto.queue_passport(c_id);
  END IF;

  IF bk IS NOT NULL AND bk->>'id' IS NOT NULL AND c_id IS NOT NULL THEN
    SELECT * INTO old FROM auto.trips WHERE crm_booking_id = (bk->>'id')::bigint;
    INSERT INTO auto.trips (crm_booking_id, contact_id, destination, start_date, end_date, pickup_at, pax, total, paid, status)
    VALUES ((bk->>'id')::bigint, c_id, coalesce(bk->>'destination', ''), (bk->>'start_date')::date, nullif(bk->>'end_date', '')::date,
            nullif(bk->>'pickup_at', '')::timestamptz, coalesce((bk->>'pax')::int, 1), coalesce((bk->>'total')::numeric, 0),
            coalesce((bk->>'paid')::numeric, 0), coalesce(nullif(bk->>'status', ''), 'confirmed'))
    ON CONFLICT (crm_booking_id) DO UPDATE SET contact_id = excluded.contact_id, destination = excluded.destination,
      start_date = excluded.start_date, end_date = excluded.end_date, pickup_at = excluded.pickup_at, pax = excluded.pax,
      total = excluded.total, paid = excluded.paid, status = excluded.status, updated_at = now()
    RETURNING * INTO t;
    t_id := t.id;
    n := n + auto.rebuild_trip(t_id);
  END IF;

  IF typ = 'enquiry.created' AND c_id IS NOT NULL THEN
    SELECT * INTO c FROM auto.contacts WHERE id = c_id;
    v := jsonb_build_object('destination', coalesce(en->>'destination', ''));
    n := n + auto.queue_traveller('enquiry_thanks', c_id, NULL, now(), 'evt:' || ev || ':enquiry_thanks', v);
    n := n + auto.queue_staff('staff_new_enquiry', 'evt:' || ev || ':staff_new_enquiry',
      v || jsonb_build_object('name', c.name, 'phone', coalesce(c.phone, '-'),
        'notes_line', CASE WHEN coalesce(en->>'notes', '') <> '' THEN E'\nNotes: ' || left(en->>'notes', 300) ELSE '' END));
  ELSIF typ IN ('payment.received','booking.created') AND t_id IS NOT NULL THEN
    -- One confirmation per booking, even if several payments come in.
    n := n + auto.queue_traveller('booking_confirmed', c_id, t_id, now(), 'trip:' || t_id || ':booking_confirmed');
    PERFORM auto.attach_invoice('trip:' || t_id || ':booking_confirmed', p->'invoice');
  ELSIF typ = 'invoice.send' AND t_id IS NOT NULL THEN
    n := n + auto.queue_traveller('invoice', c_id, t_id, now(), 'evt:' || ev || ':invoice');
    PERFORM auto.attach_invoice('evt:' || ev || ':invoice', p->'invoice');
  ELSIF typ = 'booking.updated' AND t_id IS NOT NULL AND old.id IS NOT NULL AND t.status = 'confirmed'
        AND old.start_date IS DISTINCT FROM t.start_date THEN
    -- Only a new travel date is announced; a new pickup time is in the day-before message and the pickup reminder.
    n := n + auto.queue_traveller('trip_changed', c_id, t_id, now(), 'evt:' || ev || ':trip_changed');
  ELSIF typ = 'booking.cancelled' AND t_id IS NOT NULL AND (old.id IS NULL OR old.status <> 'cancelled') THEN
    n := n + auto.queue_traveller('booking_cancelled', c_id, t_id, now(), 'trip:' || t_id || ':booking_cancelled');
  END IF;

  RETURN jsonb_build_object('ok', true, 'queued', n);
END $$;

-- Claims due messages for sending (safe with parallel runs) and returns them rendered.
-- Messages that should no longer go out are marked skipped here.
DROP FUNCTION IF EXISTS auto.claim_due(integer);
CREATE FUNCTION auto.claim_due(max_rows integer DEFAULT 20)
RETURNS TABLE (id bigint, channel text, to_addr text, subject text, body text, instance text, email_from text, media_b64 text, media_name text)
LANGUAGE plpgsql AS $$
DECLARE m record; c auto.contacts; t auto.trips; tp auto.templates; v jsonb; addr text; reason text;
BEGIN
  -- Recover rows stuck in "sending" (e.g. n8n restarted mid-run).
  UPDATE auto.messages SET status = 'pending', locked_at = NULL
   WHERE auto.messages.status = 'sending' AND locked_at < now() - interval '15 minutes';

  FOR m IN SELECT * FROM auto.messages WHERE auto.messages.status = 'pending' AND send_at <= now()
           ORDER BY send_at, auto.messages.id LIMIT max_rows FOR UPDATE SKIP LOCKED LOOP
    c := NULL; t := NULL; reason := NULL;
    SELECT * INTO tp FROM auto.templates WHERE key = m.template_key;
    IF m.contact_id IS NOT NULL THEN SELECT * INTO c FROM auto.contacts WHERE auto.contacts.id = m.contact_id; END IF;
    IF m.trip_id IS NOT NULL THEN SELECT * INTO t FROM auto.trips WHERE auto.trips.id = m.trip_id; END IF;

    addr := coalesce(m.to_addr, CASE WHEN m.channel = 'whatsapp' THEN c.phone ELSE c.email END);
    IF NOT tp.enabled THEN reason := 'template disabled';
    ELSIF m.contact_id IS NOT NULL AND c.opted_out THEN reason := 'opted out';
    ELSIF addr IS NULL THEN reason := 'no address';
    ELSIF m.trip_id IS NOT NULL AND t.status = 'cancelled' AND m.template_key <> 'booking_cancelled' THEN reason := 'trip cancelled';
    ELSIF m.template_key = 'balance_due' AND t.total - t.paid <= 0 THEN reason := 'already paid';
    ELSIF m.template_key = 'passport_expiry' AND c.passport_expiry::text <> split_part(m.dedupe_key, ':', 3) THEN reason := 'passport date changed';
    END IF;
    IF reason IS NOT NULL THEN
      UPDATE auto.messages SET status = 'skipped', last_error = reason, media_b64 = NULL WHERE auto.messages.id = m.id;
      CONTINUE;
    END IF;

    v := jsonb_build_object(
      'company', auto.setting('company_name'), 'emergency', coalesce(nullif(auto.setting('emergency_phone'), ''), 'our office'),
      'name', coalesce(c.name, ''), 'phone', coalesce(c.phone, ''),
      'passport_expiry', auto.fmt_date(c.passport_expiry),
      'destination', coalesce(t.destination, ''), 'date', auto.fmt_date(t.start_date), 'end_date', auto.fmt_date(t.end_date),
      'booking', coalesce(t.crm_booking_id::text, ''),
      'pickup_time', coalesce(to_char(t.pickup_at AT TIME ZONE auto.setting('timezone'), 'HH24:MI'), ''),
      'pickup_line', CASE WHEN t.pickup_at IS NOT NULL THEN E'\nPickup: ' || to_char(t.pickup_at AT TIME ZONE auto.setting('timezone'), 'DD Mon, HH24:MI') ELSE '' END,
      'total', auto.fmt_money(t.total), 'paid', auto.fmt_money(t.paid), 'balance', auto.fmt_money(t.total - t.paid),
      'invoice_line', CASE WHEN m.media_b64 IS NOT NULL THEN E'\nYour invoice is attached.' ELSE '' END
    ) || m.vars;

    UPDATE auto.messages SET status = 'sending', attempts = attempts + 1, locked_at = now() WHERE auto.messages.id = m.id;
    id := m.id; channel := m.channel; to_addr := addr;
    subject := auto.render(tp.subject, v) || ' - ' || auto.setting('company_name');
    body := auto.render(coalesce(m.body_override, tp.body), v);
    instance := auto.setting('wa_instance');
    email_from := auto.setting('email_from');
    media_b64 := m.media_b64; media_name := m.media_name;
    RETURN NEXT;
  END LOOP;
END $$;

-- Records a send result. Failed sends retry up to 3 times (10, then 20 minutes later);
-- after the third failure staff get one alert (never for staff messages, to avoid loops).
CREATE OR REPLACE FUNCTION auto.mark_result(m_id bigint, ok boolean, sent_body text, provider text, err text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE m auto.messages; tp auto.templates; c auto.contacts; addr text;
BEGIN
  SELECT * INTO m FROM auto.messages WHERE id = m_id;
  IF m.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'unknown message'); END IF;
  SELECT * INTO c FROM auto.contacts WHERE id = m.contact_id;
  addr := coalesce(m.to_addr, CASE WHEN m.channel = 'whatsapp' THEN c.phone ELSE c.email END, '');
  INSERT INTO auto.send_log (message_id, channel, to_addr, body, ok, provider_id, error)
  VALUES (m.id, m.channel, addr, coalesce(sent_body, ''), ok, provider, left(err, 500));
  IF ok THEN
    UPDATE auto.messages SET status = 'sent', sent_at = now(), provider_id = provider, last_error = NULL, locked_at = NULL, media_b64 = NULL WHERE id = m.id;
  ELSIF m.attempts < 3 THEN
    UPDATE auto.messages SET status = 'pending', locked_at = NULL, last_error = left(err, 500),
      send_at = now() + make_interval(mins => 10 * m.attempts) WHERE id = m.id;
  ELSE
    UPDATE auto.messages SET status = 'failed', locked_at = NULL, last_error = left(err, 500), media_b64 = NULL WHERE id = m.id;
    SELECT * INTO tp FROM auto.templates WHERE key = m.template_key;
    IF tp.audience = 'traveller' THEN
      PERFORM auto.queue_staff('staff_send_failed', 'failed:' || m.id,
        jsonb_build_object('name', coalesce(c.name, ''), 'to', addr, 'failed_title', tp.title || ' (' || m.channel || ')', 'error', left(coalesce(err, ''), 200)));
    END IF;
  END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

-- Builds and queues the 8 AM staff report.
CREATE OR REPLACE FUNCTION auto.queue_digest() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE tz text := auto.setting('timezone'); today date := (now() AT TIME ZONE tz)::date; txt text; part text;
BEGIN
  txt := 'Daily report - ' || auto.fmt_date(today);

  SELECT string_agg('- ' || c.name || ', ' || t.destination || coalesce(', pickup ' || to_char(t.pickup_at AT TIME ZONE tz, 'HH24:MI'), ''), E'\n' ORDER BY t.pickup_at NULLS LAST, c.name), count(*)::text
    INTO part FROM auto.trips t JOIN auto.contacts c ON c.id = t.contact_id WHERE t.status = 'confirmed' AND t.start_date = today;
  txt := txt || E'\n\nDepartures today:\n' || coalesce(part, '- none');

  SELECT string_agg('- ' || c.name || ', ' || t.destination, E'\n' ORDER BY c.name)
    INTO part FROM auto.trips t JOIN auto.contacts c ON c.id = t.contact_id WHERE t.status = 'confirmed' AND t.start_date = today + 1;
  txt := txt || E'\n\nTomorrow:\n' || coalesce(part, '- none');

  SELECT string_agg('- ' || c.name || ', ' || t.destination || ' on ' || auto.fmt_date(t.start_date) || ': ' || auto.fmt_money(t.total - t.paid), E'\n' ORDER BY t.start_date)
    INTO part FROM auto.trips t JOIN auto.contacts c ON c.id = t.contact_id
   WHERE t.status = 'confirmed' AND t.total > t.paid AND t.start_date BETWEEN today AND today + 14;
  txt := txt || E'\n\nBalance due (next 14 days):\n' || coalesce(part, '- none');

  SELECT count(*)::text INTO part FROM auto.messages m JOIN auto.templates k ON k.key = m.template_key
   WHERE m.status = 'failed' AND k.audience = 'traveller' AND m.created_at > now() - interval '1 day';
  txt := txt || E'\n\nFailed messages (24h): ' || part || E'\nWhatsApp: ' || auto.setting('wa_state');

  RETURN auto.queue_staff('staff_daily_digest', 'digest:' || today, jsonb_build_object('digest', txt), NULL);
END $$;

-- Stores the WhatsApp connection state; returns 'down' or 'up' only when it changes,
-- so the health monitor alerts once per outage.
CREATE OR REPLACE FUNCTION auto.record_wa_state(state text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE prev text := auto.setting('wa_state'); now_up boolean := state = 'open'; alert text := NULL;
BEGIN
  IF prev = state THEN RETURN jsonb_build_object('state', state, 'alert', NULL); END IF;
  IF now_up AND prev NOT IN ('open', 'unknown') THEN alert := 'up';
  ELSIF NOT now_up AND prev = 'open' THEN alert := 'down';
  END IF;
  INSERT INTO auto.settings (key, value, updated_at) VALUES ('wa_state', state, now())
    ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now();
  INSERT INTO auto.settings (key, value, updated_at) VALUES ('wa_state_since', now()::text, now())
    ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now();
  RETURN jsonb_build_object('state', state, 'previous', prev, 'alert', alert,
    'emails', CASE WHEN auto.setting('email_alerts_enabled') = 'true' THEN auto.setting('alert_email') ELSE '' END,
    'email_from', auto.setting('email_from'), 'company', auto.setting('company_name'));
END $$;

-- ---------- CRM settings page (called through the n8n control webhook) ----------
-- Keys the CRM may read and change. Internal keys (wa_state...) are read-only.
CREATE OR REPLACE FUNCTION auto.editable_keys() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$ SELECT ARRAY['company_name','staff_whatsapp','alert_email','email_from','emergency_phone',
  'default_country_code','currency','quiet_start','quiet_end','email_alerts_enabled','traveller_email_enabled','crm_url'] $$;

CREATE OR REPLACE FUNCTION auto.get_config() RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'settings', (SELECT jsonb_object_agg(key, value) FROM auto.settings WHERE key = ANY(auto.editable_keys())),
    'wa_state', auto.setting('wa_state'), 'wa_state_since', auto.setting('wa_state_since'),
    'templates', (SELECT jsonb_agg(jsonb_build_object('key', key, 'audience', audience, 'enabled', enabled, 'title', title,
        'subject', subject, 'body', body, 'when', CASE anchor
          WHEN 'instant' THEN 'Right away'
          WHEN 'start' THEN CASE WHEN day_offset = 0 THEN 'Travel day' ELSE abs(day_offset) || ' day(s) before the trip' END || ', ' || to_char(at_time, 'HH24:MI')
          WHEN 'end' THEN day_offset || ' day(s) after the trip ends, ' || to_char(at_time, 'HH24:MI')
          WHEN 'pickup' THEN abs(minute_offset) / 60 || ' hour(s) before pickup'
          WHEN 'passport' THEN abs(day_offset) || ' days before passport expiry'
          ELSE 'Automatic' END) ORDER BY sort) FROM auto.templates));
$$;

CREATE OR REPLACE FUNCTION auto.save_settings(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r record; v text; n integer := 0;
BEGIN
  FOR r IN SELECT key, value FROM jsonb_each_text(p) WHERE key = ANY(auto.editable_keys()) LOOP
    v := left(trim(coalesce(r.value, '')), 500);
    IF r.key IN ('quiet_start','quiet_end') AND v <> '' AND v !~ '^([01]\d|2[0-3]):[0-5]\d$' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Quiet hours must look like 21:00');
    END IF;
    IF r.key IN ('email_alerts_enabled','traveller_email_enabled') AND v NOT IN ('true','false') THEN
      RETURN jsonb_build_object('ok', false, 'error', r.key || ' must be true or false');
    END IF;
    IF r.key = 'default_country_code' AND v !~ '^\d{1,4}$' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Country code must be digits, like 974');
    END IF;
  END LOOP;
  -- Saved only after every value passed the checks above.
  FOR r IN SELECT key, value FROM jsonb_each_text(p) WHERE key = ANY(auto.editable_keys()) LOOP
    INSERT INTO auto.settings (key, value, updated_at) VALUES (r.key, left(trim(coalesce(r.value, '')), 500), now())
      ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now();
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('ok', true, 'saved', n);
END $$;

CREATE OR REPLACE FUNCTION auto.save_template(p jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE b text := trim(coalesce(p->>'body', ''));
BEGIN
  IF b = '' OR length(b) > 1500 THEN RETURN jsonb_build_object('ok', false, 'error', 'Message must be 1 to 1500 characters'); END IF;
  UPDATE auto.templates SET body = b, enabled = coalesce((p->>'enabled')::boolean, enabled) WHERE key = p->>'key';
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'Unknown template'); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;

-- Latest messages for the CRM's notifications page (50 per page).
CREATE OR REPLACE FUNCTION auto.history(page integer DEFAULT 1) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('page', greatest(page, 1), 'rows', coalesce(jsonb_agg(r ORDER BY r.sort_at DESC, r.id DESC), '[]'::jsonb))
  FROM (
    SELECT m.id, k.title, m.channel, m.status, m.attempts, m.last_error AS error,
           coalesce(m.to_addr, CASE WHEN m.channel = 'whatsapp' THEN c.phone ELSE c.email END, '') AS to_addr,
           coalesce(c.name, 'Staff') AS name, t.crm_booking_id AS booking_id,
           to_char(coalesce(m.sent_at, m.send_at) AT TIME ZONE auto.setting('timezone'), 'DD Mon YYYY HH24:MI') AS at,
           coalesce(m.sent_at, m.send_at) AS sort_at
      FROM auto.messages m JOIN auto.templates k ON k.key = m.template_key
      LEFT JOIN auto.contacts c ON c.id = m.contact_id LEFT JOIN auto.trips t ON t.id = m.trip_id
     ORDER BY coalesce(m.sent_at, m.send_at) DESC, m.id DESC
     LIMIT 50 OFFSET (greatest(page, 1) - 1) * 50
  ) r;
$$;

-- Housekeeping, run by the nightly sync: old event ids (repeats older than this are no longer
-- possible) and finished messages older than a year.
CREATE OR REPLACE FUNCTION auto.cleanup() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE n integer; m integer;
BEGIN
  DELETE FROM auto.events WHERE received_at < now() - interval '60 days';
  GET DIAGNOSTICS n = ROW_COUNT;
  DELETE FROM auto.messages WHERE status IN ('sent','skipped','cancelled','failed') AND created_at < now() - interval '1 year';
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $$;
