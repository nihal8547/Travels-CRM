import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Card, PageHeader } from "@/components/ui";
import { addUser, changeUserRole, toggleUser } from "./actions";

export default async function StaffPage() {
  const me = await requirePermission("staff.manage");
  const [users, roles] = await Promise.all([
    query<{ id: string; name: string; email: string; role_id: string; role_name: string; active: boolean }>(
      `SELECT u.id, u.name, u.email, u.role_id, r.name AS role_name, u.active
         FROM auth.users u JOIN auth.roles r ON r.id = u.role_id ORDER BY u.active DESC, u.name`),
    query<{ id: string; name: string }>("SELECT id, name FROM auth.roles ORDER BY is_system DESC, name"),
  ]);
  const roleOptions = roles.map((r) => ({ value: r.id, label: r.name }));
  return (
    <>
      <PageHeader sub title="Staff" subtitle="Staff accounts and their roles. What each role can do is set in Roles & Permissions." />
      <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <Card title="Staff accounts">
          <table className="w-full"><tbody>{users.map((u) => {
            const self = Number(u.id) === me.id;
            return (
              <tr key={u.id} className={u.active ? "" : "text-neutral-400"}>
                <td className="td font-medium">{u.name}{self && <span className="ml-2 text-xs text-neutral-500">(you)</span>}<div className="text-xs text-neutral-500">{u.email}</div></td>
                <td className="td">
                  {self ? <span className="text-sm">{u.role_name}</span> : (
                    <ActionForm action={changeUserRole} className="flex items-center gap-2">
                      <input type="hidden" name="id" value={u.id} />
                      <select name="role_id" defaultValue={u.role_id} className="input !w-44 !py-1.5" aria-label={`Role for ${u.name}`}>
                        {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                      <Submit variant="outline">Save</Submit>
                    </ActionForm>)}
                </td>
                <td className="td text-right">{!self && (
                  <form action={toggleUser}><input type="hidden" name="id" value={u.id} /><button className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100">{u.active ? "Disable" : "Enable"}</button></form>)}</td>
              </tr>);
          })}</tbody></table>
        </Card>
        <Card title="Add staff member">
          <ActionForm action={addUser} resetOnSuccess className="grid grid-cols-2 gap-3">
            <Field label="Name" name="name" required />
            <Field label="Email" name="email" type="email" required />
            <Field label="Password (min 8)" name="password" type="password" required />
            <Field label="Role" name="role_id" required defaultValue={roles.find((r) => r.name === "Staff")?.id} options={roleOptions} />
            <div className="col-span-2"><Submit>Add user</Submit></div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
