# TaskHarbor

TaskHarbor is a small, dependency-free, persistent background-job queue built with Python and SQLite. It demonstrates durable job storage, atomic job claiming, retry handling, a simple CLI, and testable queue state transitions.

## Requirements
- Python 3.10+
- No third-party runtime dependencies

## Quick start

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
python -m taskharbor.cli --db jobs.db enqueue send_email --payload '{"to":"demo@example.com"}'
python -m taskharbor.cli --db jobs.db list
python -m taskharbor.cli --db jobs.db claim
```

The `claim` command marks the oldest queued job as running. Application code can use the library to complete or fail a claimed job:

```python
from taskharbor import JobQueue

queue = JobQueue("jobs.db")
job_id = queue.enqueue("generate_report", {"month": "December"})
job = queue.claim()
if job:
    try:
        # Run the handler for job["name"] using job["payload"].
        queue.complete(job["id"], {"message": "Report generated"})
    except Exception as exc:
        queue.fail(job["id"], str(exc))
```

Failed jobs are returned to `queued` while attempts remain; after the configured maximum, they become `failed`. Claiming uses a SQLite `BEGIN IMMEDIATE` transaction so concurrent workers do not claim the same queued job.

## Tests

```bash
python -m unittest discover -s tests -v
```

## Current scope

This is a compact learning project, not a production distributed queue. It does not include a continuously running worker supervisor, scheduling, distributed locking across multiple database hosts, or a web API. SQLite is intended for a local/single-host deployment. A serverless deployment needs external persistent storage and a worker architecture suitable for the hosting platform.
