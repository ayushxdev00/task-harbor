import { createHash } from "node:crypto";
import { neon } from "@neondatabase/serverless";

const connectionString = process.env.POSTGRES_URL || process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Missing POSTGRES_URL (or DATABASE_URL). Connect the Neon integration in Vercel.");
}
export const sql = neon(connectionString);

export async function ensureSchema() {
  await sql`
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL,
      result JSONB,
      error TEXT,
      worker_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS idx_jobs_status_created ON jobs(status, created_at)`;
  await sql`
    CREATE TABLE IF NOT EXISTS api_rate_limits (
      bucket_key TEXT NOT NULL,
      window_start TIMESTAMPTZ NOT NULL,
      hits INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (bucket_key, window_start)
    )
  `;
}

export async function consumeRateLimit(req, action, limit) {
  const rawIp = req.headers["x-real-ip"]
    || (req.headers["x-forwarded-for"] || "").toString().split(",")[0].trim()
    || "unknown";
  const clientKey = createHash("sha256").update(rawIp).digest("hex");
  const bucketKey = createHash("sha256").update(action + ":" + clientKey).digest("hex");
  const rows = await sql`
    INSERT INTO api_rate_limits (bucket_key, window_start, hits)
    VALUES (${bucketKey}, date_trunc('minute', NOW()), 1)
    ON CONFLICT (bucket_key, window_start)
    DO UPDATE SET hits = api_rate_limits.hits + 1
    RETURNING hits
  `;
  return Number(rows[0]?.hits ?? limit + 1) <= limit;
}

export function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-content-type-options", "nosniff");
  res.end(JSON.stringify(body));
}

export async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64 * 1024) throw new Error("Request body is too large");
  }
  return raw ? JSON.parse(raw) : {};
}
