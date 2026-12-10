import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { PERMISSION_GROUPS } from "@/lib/permissions";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Card, PageHeader } from "@/components/ui";
import { deleteRole, saveRole } from "../actions";

type Role = { id: string; name: string; description: string | null; permissions: string[]; is_system: boolean; users: number };

function PermissionGrid({ role, mine, disabled }: { role?: Role; mine: string[]; disabled: boolean }) {
  return (
    <div className="col-span-full grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
      {PERMISSION_GROUPS.map((g) => (
        <fieldset key={g.area}>
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">{g.area}</legend>
          {g.items.map(([p, text]) => (
            <label key={p} className={`flex items-center gap-2 py-0.5 text-sm ${!mine.includes(p) ? "text-neutral-400" : ""}`}>
              <input type="checkbox" name="permissions" value={p} defaultChecked={role ? role.permissions.includes(p) : false}
                disabled={disabled || !mine.includes(p)} className="accent-neutral-950" />
              {text}
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

export default async function RolesPage() {
  const me = await requirePermission("roles.manage");
  const roles = await query<Role>(
    `SELECT r.id, r.name, r.description, r.permissions, r.is_system, count(u.id)::int AS users
       FROM auth.roles r LEFT JOIN auth.users u ON u.role_id = r.id
      GROUP BY r.id ORDER BY r.is_system DESC, r.name`);
  return (
    <>
      <PageHeader sub title="Roles & permissions" subtitle="Create roles and choose what each role can see and do. Then give staff a role on the Staff page." />
      <div className="space-y-4">
        {roles.map((r) => {
          const locked = r.is_system || Number(r.id) === me.roleId;
          return (
            <details key={r.id} className="card p-5">
              <summary className="flex cursor-pointer items-center gap-3">
                <span className="font-semibold">{r.name}</span>
                <span className="text-xs text-neutral-500">{r.description}</span>
                <span className="ml-auto text-xs text-neutral-500">{r.users} staff · {r.permissions.length} permissions{r.is_system ? " · built-in" : ""}</span>
              </summary>
              <ActionForm action={saveRole} className="mt-4 grid grid-cols-2 gap-4">
                <input type="hidden" name="id" value={r.id} />
                <Field label="Role name" name="name" id={`name_${r.id}`} required defaultValue={r.name} />
                <Field label="Description" name="description" id={`desc_${r.id}`} defaultValue={r.description} />
                <PermissionGrid role={r} mine={me.permissions} disabled={locked} />
                {locked ? (
                  <p className="col-span-full text-xs text-neutral-500">{r.is_system ? "The Admin role always has full access and can't be changed." : "You can't change your own role."}</p>
                ) : <div className="col-span-full"><Submit>Save role</Submit></div>}
              </ActionForm>
              {!locked && (
                <ActionForm action={deleteRole} className="mt-3">
                  <input type="hidden" name="id" value={r.id} />
                  <Submit variant="outline">Delete role</Submit>
                </ActionForm>)}
            </details>
          );
        })}
        <Card title="New role">
          <ActionForm action={saveRole} resetOnSuccess className="grid grid-cols-2 gap-4">
            <Field label="Role name" name="name" id="new_role_name" required placeholder="e.g. Accounts, Operations" />
            <Field label="Description" name="description" id="new_role_desc" />
            <PermissionGrid mine={me.permissions} disabled={false} />
            <div className="col-span-full"><Submit>Create role</Submit></div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
