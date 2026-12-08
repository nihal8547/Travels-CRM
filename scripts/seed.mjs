// Creates the first admin user, and with --demo adds sample data.
// Usage: npm run db:seed -- --email you@example.com --password 'StrongPass123' [--name "Your Name"] [--demo]
import pg from "pg";
import bcrypt from "bcryptjs";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const email = arg("email");
const password = arg("password");
const name = arg("name", "Admin");
const demo = args.includes("--demo");

if (!email || !password || password.length < 8) {
  console.error("Give --email and --password (at least 8 characters).");
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  await client.query("BEGIN");
  const hash = await bcrypt.hash(password, 12);
  const { rows: [admin] } = await client.query(
    `INSERT INTO auth.users (name, email, password_hash, role_id) VALUES ($1,$2,$3,(SELECT id FROM auth.roles WHERE name = 'Admin'))
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role_id = EXCLUDED.role_id, active = true
     RETURNING id`,
    [name, email, hash],
  );
  console.log(`Admin ready: ${email}`);

  if (demo) {
    const staffHash = await bcrypt.hash(password, 12);
    const { rows: [staff] } = await client.query(
      `INSERT INTO auth.users (name, email, password_hash, role_id) VALUES ('Sana','sana@example.com',$1,(SELECT id FROM auth.roles WHERE name = 'Staff'))
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [staffHash]);
    const pk = async (n, d, days, price, cost) => (await client.query(
      `INSERT INTO ops.packages (name, destination, days, price, cost) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [n, d, days, price, cost])).rows[0].id;
    const dubai = await pk("Dubai City Break", "Dubai", 4, 3200, 2500);
    await pk("Umrah Standard", "Makkah & Madinah", 7, 4500, 3600);
    await pk("Baku Explorer", "Baku, Azerbaijan", 5, 3900, 3000);
    await client.query(`INSERT INTO ops.vendors (name, type, contact, phone) VALUES
      ('Al Noor Transport','transport','Ali','+97433000001'),
      ('Grand Palace Hotel','hotel','Reservations','+971400000002'),
      ('Qatar Airways','airline','Agency desk','+97440230000')`);
    const cust = async (n, p, e, pe) => (await client.query(
      `INSERT INTO crm.customers (name, phone, email, passport_expiry) VALUES ($1,$2,$3,$4)
       ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [n, p, e, pe])).rows[0].id;
    const c1 = await cust("Ahmed Al-Thani", "+97455004410", "ahmed@example.com", "2027-03-01");
    const c2 = await cust("Fathima Rasheed", "+919800002201", null, "2029-08-10");
    const c3 = await cust("John Mathew", "+97450007782", "john@example.com", "2030-01-20");
    const enq = async (c, d, t, pax, st, a, fu) => (await client.query(
      `INSERT INTO crm.enquiries (customer_id, destination, travel_date, pax, status, assigned_to, follow_up_date, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'whatsapp') RETURNING id`, [c, d, t, pax, st, a, fu])).rows[0].id;
    await enq(c1, "Dubai", "2026-12-18", 4, "new", staff.id, null);
    await enq(c2, "Umrah package", "2027-01-02", 2, "follow_up", admin.id, "2026-12-07");
    const e3 = await enq(c3, "Baku, Azerbaijan", "2026-12-22", 3, "booked", staff.id, null);
    const { rows: [b] } = await client.query(
      `INSERT INTO ops.bookings (enquiry_id, customer_id, package_id, destination, start_date, end_date, pax, total_amount, created_by)
       VALUES ($1,$2,$3,'Baku, Azerbaijan','2026-12-22','2026-12-27',3,11700,$4) RETURNING id`, [e3, c3, dubai, admin.id]);
    await client.query(`INSERT INTO finance.payments (booking_id, amount, method, received_by) VALUES ($1, 5000, 'bank_transfer', $2)`, [b.id, admin.id]);
    await client.query(`INSERT INTO ops.operations (booking_id, op_date, op_time, type, title, assigned_to) VALUES
      ($1, '2026-12-22', '06:30', 'pickup', 'Airport pickup - John Mathew', $2)`, [b.id, staff.id]);
    console.log("Demo data added.");
  }
  await client.query("COMMIT");
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("Seed failed:", err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
