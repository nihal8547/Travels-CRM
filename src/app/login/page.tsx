import { ActionForm, Submit } from "@/components/action-form";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/dal";
import { login } from "./actions";

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-950 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-950 text-lg text-white">✈</span>
          <div>
            <p className="text-lg font-bold">TravelDesk</p>
            <p className="text-xs text-neutral-500">Sign in to your account</p>
          </div>
        </div>
        <ActionForm action={login} className="space-y-4">
          <div>
            <label htmlFor="email" className="lbl">Email</label>
            <input id="email" name="email" type="email" autoComplete="username" required className="input" />
          </div>
          <div>
            <label htmlFor="password" className="lbl">Password</label>
            <input id="password" name="password" type="password" autoComplete="current-password" required className="input" />
          </div>
          <div className="pt-2 [&>button]:w-full"><Submit>Sign in</Submit></div>
        </ActionForm>
      </div>
    </main>
  );
}
