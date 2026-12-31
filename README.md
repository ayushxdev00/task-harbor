# TaskHarbor

TaskHarbor demonstrates a persistent background-job queue in two environments:

- **Local learning version:** Python 3.10+ and SQLite, with a small CLI and unit tests.
- **Deployed serverless version:** Node.js API routes on Vercel with Neon PostgreSQL storage and a browser dashboard.

## Local Python quick start

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
python -m taskharbor.cli --db jobs.db enqueue send_email --payload '{"to":"demo@example.com"}'
python -m taskharbor.cli --db jobs.db list
python -m taskharbor.cli --db jobs.db claim
python -m unittest discover -s tests -v
```

The Python queue supports durable storage, atomic claiming, retries, completion/failure transitions, and a CLI.

## Vercel + Neon deployment

The deployed version uses `@neondatabase/serverless` and the `POSTGRES_URL` environment variable (with `DATABASE_URL` as a fallback). The Neon Marketplace integration should inject this value into the Vercel project for Preview and Production.

### API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Check database connectivity |
| GET | `/api/jobs` | List the latest 100 jobs |
| GET | `/api/jobs?status=queued` | Filter jobs by status |
| POST | `/api/jobs` | Enqueue a job |
| POST | `/api/worker` | Protected worker actions: `claim`, `complete`, `fail` |

Example enqueue request:

```json
{ "name": "generate_report", "payload": { "month": "December" }, "max_attempts": 3 }
```

Worker calls require `Authorization: Bearer <WORKER_API_TOKEN>`. Set a strong `WORKER_API_TOKEN` in Vercel before connecting an external worker. The claim operation is one atomic PostgreSQL statement using `FOR UPDATE SKIP LOCKED`, so concurrent workers do not receive the same queued job.

### Important serverless limitation

Vercel Functions are request-driven; they are not an always-on worker supervisor. This repository provides the durable queue and protected worker API, but **does not run jobs continuously by itself**. Connect a separate worker runtime or scheduled process to poll `/api/worker` to execute jobs. Public demo safeguards: the enqueue route is limited to 5 requests per client IP per minute, the list route to 60 requests per IP per minute, job payloads are capped at 4 KB, and public list/create responses omit payloads, results, worker IDs, and internal error details. Rate limits are enforced in Neon. This is a learning demo, not a production multi-tenant queue: do not submit confidential or personal data.

### Environment

- `POSTGRES_URL` — provided by the Neon Vercel integration.
- `DATABASE_URL` — supported fallback.
- `WORKER_API_TOKEN` — optional until a worker is connected; required by the worker endpoint.

For local serverless API development, install dependencies with `npm install` and use Vercel's local development workflow with the environment variables above. The Python/SQLite learning version does not require Node.js or a database service.

## Tests

```bash
python -m unittest discover -s tests -v
npm test
```
