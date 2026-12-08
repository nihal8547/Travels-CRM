import "server-only";
import { query } from "./db";

// Connection settings saved from the Integrations page. A value saved there
// wins over the same setting in the environment (.env).
export type ConfigKey = "notify_webhook_url" | "notify_webhook_token";

const ENV_FALLBACK: Record<ConfigKey, string | undefined> = {
  notify_webhook_url: process.env.NOTIFY_WEBHOOK_URL,
  notify_webhook_token: process.env.NOTIFY_WEBHOOK_TOKEN,
};

export async function getConfig(keys: ConfigKey[]): Promise<Record<ConfigKey, string | undefined>> {
  const rows = await query<{ key: ConfigKey; value: string }>("SELECT key, value FROM notify.config WHERE key = ANY($1)", [keys]);
  const out = {} as Record<ConfigKey, string | undefined>;
  for (const k of keys) out[k] = rows.find((r) => r.key === k)?.value || ENV_FALLBACK[k] || undefined;
  return out;
}

export async function setConfig(key: ConfigKey, value: string | null) {
  if (!value) await query("DELETE FROM notify.config WHERE key = $1", [key]);
  else await query(
    `INSERT INTO notify.config (key, value) VALUES ($1,$2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, value]);
}
