import "server-only";
import { after } from "next/server";
import { query } from "./db";

// Activity log: who changed what. Rows are written after the response is sent,
// so logging never slows a page down, and a logging error never breaks a save.
export type Actor = { userId: number | null; name: string };

export const userActor = (u: { id: number; name: string }): Actor => ({ userId: u.id, name: u.name });
export const apiActor = (c: { name: string; actorId: number | null }): Actor => ({ userId: c.actorId, name: `API: ${c.name}` });
export const SYSTEM: Actor = { userId: null, name: "System" };

export function logActivity(
  actor: Actor,
  action: string,
  entity: string,
  entityId: number | null,
  summary: string,
  details?: Record<string, unknown>,
) {
  const args = [actor.userId, actor.name.slice(0, 120), action, entity, entityId, summary.slice(0, 300), details ? JSON.stringify(details) : null];
  const write = () =>
    query("INSERT INTO audit.log (user_id, actor, action, entity, entity_id, summary, details) VALUES ($1,$2,$3,$4,$5,$6,$7)", args)
      .catch((e) => console.error("[audit]", e));
  try {
    after(write);
  } catch {
    // Outside a request (scripts, reminders): write straight away.
    void write();
  }
}
