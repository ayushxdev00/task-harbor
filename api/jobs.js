import { randomUUID } from "node:crypto";
import { sql, ensureSchema, sendJson, readJson } from "../lib/db.js";

export default async function handler(req, res) {
  try {
    await ensureSchema();

    if (req.method === "GET") {
      const status = typeof req.query?.status === "string" ? req.query.status : null;
      const allowed = ["queued", "running", "succeeded", "failed"];
      if (status && !allowed.includes(status)) {
        return sendJson(res, 400, { error: "Invalid status filter" });
      }
      const rows = status
        ? await sql`SELECT * FROM jobs WHERE status = ${status} ORDER BY created_at DESC LIMIT 100`
        : await sql`SELECT * FROM jobs ORDER BY created_at DESC LIMIT 100`;
      return sendJson(res, 200, { jobs: rows });
    }

    if (req.method === "POST") {
      const body = await readJson(req);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const payload = body.payload ?? {};
      const maxAttempts = Number(body.max_attempts ?? 3);
      if (!name || name.length > 120) return sendJson(res, 400, { error: "name is required (max 120 characters)" });
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        return sendJson(res, 400, { error: "payload must be a JSON object" });
      }
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
        return sendJson(res, 400, { error: "max_attempts must be an integer from 1 to 20" });
      }
      if (JSON.stringify(payload).length > 32 * 1024) return sendJson(res, 413, { error: "payload exceeds 32 KB" });

      const id = randomUUID();
      const rows = await sql`
        INSERT INTO jobs (id, name, payload, status, max_attempts)
        VALUES (${id}, ${name}, ${JSON.stringify(payload)}::jsonb, 'queued', ${maxAttempts})
        RETURNING *
      `;
      return sendJson(res, 201, { job: rows[0] });
    }

    res.setHeader("allow", "GET, POST");
    return sendJson(res, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error("Jobs endpoint failed:", error.message);
    return sendJson(res, 500, { error: "Unable to process jobs request" });
  }
}
