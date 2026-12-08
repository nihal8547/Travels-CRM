"use client";
import { createContext, useActionState, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { ActionState } from "@/lib/forms";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;
const PendingContext = createContext(false);

// Submits to a server action. Unlike a plain <form action>, the fields are NOT
// cleared when the server returns an error, so the user can fix and resubmit.
export function ActionForm({
  action,
  children,
  className = "",
  resetOnSuccess = false,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const [pending, startTransition] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  useEffect(() => {
    if (resetOnSuccess && state?.ok) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form
      ref={ref}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return; // ignore double clicks
        // Check file sizes before sending, so a big file fails fast with a clear message.
        for (const input of e.currentTarget.querySelectorAll<HTMLInputElement>("input[type=file][data-max-bytes]")) {
          const max = Number(input.dataset.maxBytes);
          if ([...(input.files ?? [])].some((f) => f.size > max)) {
            setLocalError(`The file is bigger than ${Math.round(max / 1024 / 1024)} MB.`);
            return;
          }
        }
        setLocalError(null);
        const fd = new FormData(e.currentTarget);
        startTransition(() => formAction(fd));
      }}
    >
      <PendingContext.Provider value={pending}>{children}</PendingContext.Provider>
      {localError && !pending && (
        <p role="alert" className="col-span-full mt-2 rounded-lg border border-neutral-950 bg-neutral-50 px-3 py-2 text-sm">{localError}</p>
      )}
      {!localError && state?.error && !pending && (
        <p role="alert" className="col-span-full mt-2 rounded-lg border border-neutral-950 bg-neutral-50 px-3 py-2 text-sm">
          {state.error}
        </p>
      )}
      {state?.ok && !pending && <p className="col-span-full mt-2 text-sm text-neutral-600">{state.ok}</p>}
      {state?.secret && !pending && (
        <div className="col-span-full mt-2 rounded-lg border border-neutral-950 bg-neutral-950 p-3 text-white">
          <p className="mb-1 text-xs text-neutral-300">Copy this now. It will not be shown again.</p>
          <code data-testid="secret" className="block select-all break-all font-mono text-sm">{state.secret}</code>
        </div>
      )}
    </form>
  );
}

export function Submit({ children, variant = "solid" }: { children: ReactNode; variant?: "solid" | "outline" }) {
  const pending = useContext(PendingContext);
  return (
    <button type="submit" disabled={pending} className={variant === "solid" ? "btn" : "btn-outline"}>
      {pending ? "Saving…" : children}
    </button>
  );
}
