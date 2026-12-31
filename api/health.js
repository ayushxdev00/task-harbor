import { sql, sendJson } from "../lib/db.js";

export default async function handler(_req, res) {
  try {
    const rows = await sql`SELECT 1 AS ok`;
    sendJson(res, 200, { ok: rows[0]?.ok === 1, service: "TaskHarbor API", storage: "Neon Postgres" });
  } catch (error) {
    console.error("Health check failed:", error.message);
    sendJson(res, 503, { ok: false, error: "Database unavailable or not configured" });
  }
}
