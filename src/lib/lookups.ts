import "server-only";
import { cache } from "react";
import { query } from "./db";

// Dropdown data. cache() means each list is loaded at most once per request.
export const getStaff = cache(() =>
  query<{ id: string; name: string }>("SELECT id, name FROM auth.users WHERE active ORDER BY name"),
);
export const getPackages = cache(() =>
  query<{ id: string; name: string; destination: string; price: string; days: number }>(
    "SELECT id, name, destination, price, days FROM ops.packages WHERE active ORDER BY name",
  ),
);
export const getVendors = cache(() =>
  query<{ id: string; name: string; type: string }>("SELECT id, name, type FROM ops.vendors ORDER BY name"),
);

export const asOptions = (rows: { id: string; name: string }[]) => rows.map((r) => ({ value: r.id, label: r.name }));
