import { randomUUID } from "node:crypto";
import { sql, ensureSchema, consumeRateLimit, sendJson, readJson } from "../lib/db.js";

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("allow", "GET, POST");
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  try {
    await ensureSchema();
    const action = req.method === "POST" ? "enqueue" : "list";
    const limit = req.method === "POST" ? 5 : 60;
    if (!(await consumeRateLimit(req, action, limit))) {
      res.setHeader("retry-after", "60");
      return sendJson(res, 429, { error: "Rate limit reached. Please wait a minute and try again." });
    }

    if (req.method === "GET") {
      const status = typeof req.query?.status === "string" ? req.query.status : null;
      const allowed = ["queued", "running", "succeeded", "failed"];
      if (status && !allowed.includes(status)) {
        return sendJson(res, 400, { error: "Invalid status filter" });
      }
      // Public responses deliberately omit payloads, results, worker IDs, and error details.
      const rows = status
        ? await sql`SELECT id, name, status, attempts, max_attempts, created_at, updated_at FROM jobs WHERE status = ${status} ORDER BY created_at DESC LIMIT 50`
        : await sql`SELECT id, name, status, attempts, max_attempts, created_at, updated_at FROM jobs ORDER BY created_at DESC LIMIT 50`;
      return sendJson(res, 200, { jobs: rows });
    }

    const body = await readJson(req);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const payload = body.payload ?? {};
    const maxAttempts = Number(body.max_attempts ?? 3);
    if (!name || name.length > 120) return sendJson(res, 400, { error: "name is required (max 120 characters)" });
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return sendJson(res, 400, { error: "payload must be a JSON object" });
    }
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
      return sendJson(res, 400, { error: "max_attempts must be an integer from 1 to 5" });
    }
    if (JSON.stringify(payload).length > 4 * 1024) return sendJson(res, 413, { error: "payload exceeds 4 KB" });

    const id = randomUUID();
    const rows = await sql`
      INSERT INTO jobs (id, name, payload, status, max_attempts)
      VALUES (${id}, ${name}, ${JSON.stringify(payload)}::jsonb, 'queued', ${maxAttempts})
      RETURNING id, name, status, attempts, max_attempts, created_at, updated_at
    `;
    return sendJson(res, 201, { job: rows[0] });
  } catch (error) {
    console.error("Jobs endpoint failed:", error.message);
    return sendJson(res, 500, { error: "Unable to process jobs request" });
  }
}
