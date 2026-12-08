import { api } from "@/lib/api";
import { CURRENCY } from "@/lib/format";

// GET /api/v1 — check that a key works.
export const GET = api("read", async (_req, client) =>
  Response.json({ ok: true, key: client.name, scope: client.scope, currency: CURRENCY, docs: "See docs/API.md in the repository" }));
