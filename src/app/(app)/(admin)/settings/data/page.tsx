import { redirect } from "next/navigation";
import { requireUser, can } from "@/lib/dal";
import { EXPORTS } from "@/lib/export";
import { listBackups } from "@/lib/backup";
import { todayISO } from "@/lib/format";
import { Card, Empty, PageHeader } from "@/components/ui";
import { size } from "@/components/documents";

export default async function DataPage() {
  const user = await requireUser();
  const canExport = can(user, "data.export");
  const canBackup = can(user, "backup.manage");
  if (!canExport && !canBackup) redirect("/no-access");
  const backups = canBackup ? await listBackups() : { ok: false, files: [] };
  const sheets = Object.entries(EXPORTS).filter(([, s]) => can(user, s.perm));
  const today = todayISO();
  const tz = process.env.APP_TIMEZONE ?? "Asia/Qatar";
  const fmt = (d: Date) => d.toLocaleString("en-GB", { timeZone: tz, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <>
      <PageHeader sub title="Backup & Export" subtitle="Download your data to Excel, and keep copies of the whole database" />
      <div className="grid gap-4 xl:grid-cols-2">
        {canExport && (
          <Card title="Export to Excel">
            <form action="/files/export" method="get" className="grid grid-cols-2 gap-4">
              <div><label className="lbl" htmlFor="from">From</label><input id="from" name="from" type="date" className="input" defaultValue={today.slice(0, 5) + "01-01"} /></div>
              <div><label className="lbl" htmlFor="to">To</label><input id="to" name="to" type="date" className="input" defaultValue={today} /></div>
              <fieldset className="col-span-2">
                <legend className="lbl">Sheets</legend>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  {sheets.map(([k, s]) => (
                    <label key={k} className="flex items-center gap-2"><input type="checkbox" name="sheets" value={k} defaultChecked /> {s.title}</label>))}
                </div>
              </fieldset>
              <p className="col-span-2 text-xs text-neutral-500">One Excel file, one sheet each. Customers are always all customers; other sheets use the dates (bookings and expenses by trip start).</p>
              <div className="col-span-2"><button className="btn">⇩ Download Excel</button></div>
            </form>
          </Card>
        )}
        {canBackup && (
          <Card title="Database backups">
            <form action="/files/backup-now" method="post" className="mb-4 flex items-center gap-3">
              <button className="btn">⇩ Backup now</button>
              <span className="text-xs text-neutral-500">Downloads a full copy of the database right now.</span>
            </form>
            <p className="mb-2 text-sm font-semibold">Daily automatic backups</p>
            {!backups.ok ? (
              <p className="rounded-lg border border-neutral-950 bg-neutral-50 px-3 py-2 text-sm">The backup folder is not connected. With Docker, the <code>backup</code> service makes one every day and keeps 14 days (see README).</p>
            ) : backups.files.length === 0 ? <Empty>No daily backups yet. The first one is made tonight.</Empty> : (
              <table className="w-full"><tbody>{backups.files.map((f) => (
                <tr key={f.name}>
                  <td className="td font-mono text-xs">{f.name}</td><td className="td text-neutral-500">{fmt(f.at)}</td><td className="td">{size(f.size)}</td>
                  <td className="td text-right"><a href={`/files/backup/${f.name}`} className="text-xs font-semibold hover:underline">Download</a></td>
                </tr>))}</tbody></table>
            )}
            <p className="mt-4 text-xs text-neutral-500">To restore a backup file, see &quot;Backups and restore&quot; in the README. Restoring replaces all current data.</p>
          </Card>
        )}
      </div>
    </>
  );
}
