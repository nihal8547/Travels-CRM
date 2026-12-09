"use client";
import { useState } from "react";

// Password input with a Show/Hide button and a Caps Lock warning.
export function PasswordField() {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const check = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.("CapsLock") ?? false);
  return (
    <div>
      <label htmlFor="password" className="lbl">Password</label>
      <div className="relative">
        <input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required
          className="input !py-2.5 pr-16" onKeyUp={check} onKeyDown={check} />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-2 my-auto h-7 rounded-md px-2 text-xs font-semibold text-neutral-600 hover:bg-neutral-100">
          {show ? "Hide" : "Show"}
        </button>
      </div>
      {caps && <p className="mt-1.5 text-xs font-semibold text-neutral-950">Caps Lock is on</p>}
    </div>
  );
}
