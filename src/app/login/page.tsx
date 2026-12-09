import { ActionForm, Submit } from "@/components/action-form";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/dal";
import { getConfig } from "@/lib/config";
import { login } from "./actions";
import { PasswordField } from "./password-field";

export const metadata = { title: "Sign in" };

// Decorative flight routes for the brand panel (pure SVG, no images to load).
function Routes() {
  return (
    <svg viewBox="0 0 600 600" className="absolute inset-0 h-full w-full opacity-[0.18]" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <g fill="none" stroke="white" strokeWidth="1.2" strokeDasharray="3 7">
        <path d="M40 470 C 180 260, 380 230, 560 110" />
        <path d="M20 330 C 200 170, 420 200, 590 300" />
        <path d="M90 580 C 230 420, 430 400, 580 470" />
        <path d="M60 140 C 220 60, 380 80, 520 30" />
      </g>
      <g fill="white">
        {[[40, 470], [560, 110], [20, 330], [590, 300], [90, 580], [580, 470], [60, 140], [520, 30], [300, 255]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3.5" />)}
      </g>
    </svg>
  );
}

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  // The login page still opens if the settings can't be read; it just shows the default name.
  const { company_name } = await getConfig(["company_name"]).catch(() => ({ company_name: undefined }));
  const name = company_name || "TravelDesk";
  const tz = process.env.APP_TIMEZONE ?? "Asia/Qatar";
  const today = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: tz }).format(new Date());
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: tz }).format(new Date()));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const year = new Date().getFullYear();

  return (
    <main className="grid min-h-screen bg-white lg:grid-cols-[1.1fr_1fr]">
      {/* Brand panel (large screens) */}
      <section className="relative hidden overflow-hidden bg-neutral-950 p-12 text-white lg:flex lg:flex-col">
        <Routes />
        <div className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-xl text-neutral-950">✈</span>
          <span className="text-xl font-bold tracking-tight">{name}</span>
        </div>
        <div className="relative mt-auto max-w-md">
          <p className="text-sm text-neutral-400">{today}</p>
          <h1 className="mt-3 text-4xl font-bold leading-tight tracking-tight">Every enquiry, booking and riyal in one place.</h1>
          <ul className="mt-8 space-y-3 text-sm text-neutral-300">
            {["Enquiries, follow-ups and bookings", "Payments, refunds and invoices", "Visas, documents and daily operations", "Clear profit and loss for the owner"].map((t) => (
              <li key={t} className="flex items-center gap-3"><span className="flex h-5 w-5 items-center justify-center rounded-full border border-neutral-600 text-[10px]">✓</span>{t}</li>))}
          </ul>
        </div>
        <p className="relative mt-12 text-xs text-neutral-500">© {year} {name}</p>
      </section>

      {/* Sign-in form */}
      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-950 text-lg text-white">✈</span>
            <span className="text-lg font-bold tracking-tight">{name}</span>
          </div>
          <p className="text-sm font-medium text-neutral-500">{greet}</p>
          <h2 className="mt-1 text-3xl font-bold tracking-tight">Sign in</h2>
          <p className="mt-2 text-sm text-neutral-500">Use the email and password your admin gave you.</p>

          <ActionForm action={login} className="mt-8 space-y-5">
            <div>
              <label htmlFor="email" className="lbl">Email</label>
              <input id="email" name="email" type="email" autoComplete="username" required autoFocus placeholder="name@company.com" className="input !py-2.5" />
            </div>
            <PasswordField />
            <div className="pt-1 [&>button]:w-full [&>button]:!py-2.5"><Submit>Sign in</Submit></div>
          </ActionForm>

          <div className="mt-8 rounded-lg bg-neutral-50 px-4 py-3 text-xs text-neutral-600">
            <b>Forgot your password?</b> Ask your admin to set a new one in Settings.
          </div>
          <p className="mt-6 flex items-center gap-2 text-xs text-neutral-400">
            <span aria-hidden="true">🔒</span> Secure sign-in. You stay signed in for 12 hours on this device.
          </p>
        </div>
      </section>
    </main>
  );
}
