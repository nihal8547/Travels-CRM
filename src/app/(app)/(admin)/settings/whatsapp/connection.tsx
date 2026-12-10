"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { whatsappConnect, whatsappDisconnect, whatsappStatus, type WaState } from "./actions";

const LABEL: Record<string, string> = {
  open: "Connected", connecting: "Waiting for scan", close: "Disconnected", not_created: "Not set up yet",
  unknown: "Unknown", unreachable: "Cannot reach the automation server",
};

// Shows the WhatsApp connection, and a QR code to scan with the business phone
// (WhatsApp > Linked devices > Link a device). While the QR is on screen the
// status is checked every 4 seconds, for at most 2 minutes.
export function WhatsAppConnection({ initial }: { initial: WaState }) {
  const [st, setSt] = useState<WaState>(initial);
  const [qr, setQr] = useState<{ img: string | null; code: string | null } | null>(null);
  const [pending, start] = useTransition();
  const polls = useRef(0);

  useEffect(() => {
    if (!qr) return;
    polls.current = 0;
    const t = setInterval(async () => {
      polls.current += 1;
      const s = await whatsappStatus();
      if (!s.error) setSt(s);
      if (s.state === "open" || polls.current >= 30) { setQr(null); clearInterval(t); }
    }, 4000);
    return () => clearInterval(t);
  }, [qr]);

  const state = st.error ? "unreachable" : st.state ?? "unknown";
  const connected = state === "open";
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <span className={`inline-block h-3 w-3 rounded-full ${connected ? "bg-neutral-950" : "border-2 border-neutral-950"}`} />
        <div className="flex-1">
          <p className="font-semibold" data-testid="wa-state">{LABEL[state] ?? state}</p>
          {connected && st.number && <p className="text-xs text-neutral-500">{st.number.replace(/@.*/, "")}</p>}
          {st.error && <p className="text-xs text-neutral-500">{st.error}</p>}
        </div>
        <button type="button" className="btn-outline" disabled={pending}
          onClick={() => start(async () => { const s = await whatsappStatus(); setSt(s); })}>Refresh</button>
        {connected ? (
          <button type="button" className="btn-outline" disabled={pending}
            onClick={() => start(async () => {
              if (!window.confirm("Disconnect WhatsApp? Messages will wait until you connect again.")) return;
              await whatsappDisconnect(); setSt(await whatsappStatus());
            })}>Disconnect</button>
        ) : (
          <button type="button" className="btn" disabled={pending}
            onClick={() => start(async () => {
              const r = await whatsappConnect();
              if (r.error) { setSt({ ...st, error: r.error }); return; }
              if (r.state === "open") { setSt(await whatsappStatus()); return; }
              setSt({ state: "connecting" });
              setQr({ img: r.qrBase64 ?? null, code: r.pairingCode ?? null });
            })}>{pending ? "Please wait…" : "Connect (show QR)"}</button>
        )}
      </div>
      {qr && (
        <div className="rounded-lg border border-neutral-200 p-4 text-center">
          {qr.img && /^data:image\/(png|jpeg);base64,/.test(qr.img) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr.img} alt="WhatsApp QR code" className="mx-auto h-64 w-64" />
          )}
          {qr.code && <p className="mt-2 font-mono text-lg tracking-widest">{qr.code}</p>}
          <p className="mt-2 text-sm">On the business phone open <b>WhatsApp → Settings → Linked devices → Link a device</b> and scan this code.</p>
          <p className="mt-1 text-xs text-neutral-500">This page updates by itself once the phone is linked. The code expires after about a minute; press Connect again for a new one.</p>
        </div>
      )}
    </div>
  );
}
