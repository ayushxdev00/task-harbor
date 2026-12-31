import { sql, ensureSchema, sendJson, readJson } from "../lib/db.js";

function authorized(req) {
  const expected = process.env.WORKER_API_TOKEN;
  const supplied = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  return Boolean(expected && supplied && supplied === expected);
}

export default async function handler(req, res) {
  if (!authorized(req)) return sendJson(res, 401, { error: "A valid worker bearer token is required" });
  if (req.method !== "POST") {
    res.setHeader("allow", "POST");
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  try {
    await ensureSchema();
    const body = await readJson(req);

    if (body.action === "claim") {
      const workerId = typeof body.worker_id === "string" && body.worker_id.trim()
        ? body.worker_id.trim().slice(0, 120) : "worker";
      const rows = await sql`
        WITH candidate AS (
          SELECT id FROM jobs
          WHERE status = 'queued'
          ORDER BY created_at
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        UPDATE jobs
        SET status = 'running', attempts = attempts + 1,
            worker_id = ${workerId}, updated_at = NOW()
        FROM candidate
        WHERE jobs.id = candidate.id
        RETURNING jobs.*
      `;
      return sendJson(res, 200, { job: rows[0] ?? null });
    }

    if (body.action === "complete") {
      if (typeof body.id !== "string" || !body.id) return sendJson(res, 400, { error: "id is required" });
      const result = body.result === undefined ? null : JSON.stringify(body.result);
      const rows = await sql`
        UPDATE jobs SET status = 'succeeded', result = ${result}::jsonb,
          error = NULL, updated_at = NOW()
        WHERE id = ${body.id} AND status = 'running'
        RETURNING *
      `;
      return rows.length
        ? sendJson(res, 200, { job: rows[0] })
        : sendJson(res, 409, { error: "Job not found or is not running" });
    }

    if (body.action === "fail") {
      if (typeof body.id !== "string" || !body.id) return sendJson(res, 400, { error: "id is required" });
      const message = String(body.error || "Job failed").slice(0, 2000);
      const rows = await sql`
        UPDATE jobs
        SET status = CASE WHEN attempts < max_attempts THEN 'queued' ELSE 'failed' END,
            error = ${message}, updated_at = NOW()
        WHERE id = ${body.id} AND status = 'running'
        RETURNING *
      `;
      return rows.length
        ? sendJson(res, 200, { job: rows[0] })
        : sendJson(res, 409, { error: "Job not found or is not running" });
    }

    return sendJson(res, 400, { error: "action must be claim, complete, or fail" });
  } catch (error) {
    console.error("Worker endpoint failed:", error.message);
    return sendJson(res, 500, { error: "Unable to process worker request" });
  }
}
