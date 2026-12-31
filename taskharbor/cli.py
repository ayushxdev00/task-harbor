"""Command-line interface for TaskHarbor."""
import argparse
import json
from .queue import JobQueue


def main() -> None:
    parser = argparse.ArgumentParser(description="Inspect and manage the TaskHarbor job queue")
    parser.add_argument("--db", default="taskharbor.db", help="SQLite database path")
    sub = parser.add_subparsers(dest="command", required=True)
    add = sub.add_parser("enqueue", help="Add a job")
    add.add_argument("name")
    add.add_argument("--payload", default="{}", help="JSON object")
    add.add_argument("--max-attempts", type=int, default=3)
    sub.add_parser("claim", help="Claim the next queued job")
    ls = sub.add_parser("list", help="List jobs")
    ls.add_argument("--status", choices=["queued", "running", "succeeded", "failed"])
    get = sub.add_parser("get", help="Get a job")
    get.add_argument("job_id")
    args = parser.parse_args()
    queue = JobQueue(args.db)
    if args.command == "enqueue":
        payload = json.loads(args.payload)
        if not isinstance(payload, dict):
            parser.error("--payload must be a JSON object")
        print(queue.enqueue(args.name, payload, args.max_attempts))
    elif args.command == "claim":
        print(json.dumps(queue.claim(), indent=2))
    elif args.command == "list":
        print(json.dumps(queue.list_jobs(args.status), indent=2))
    elif args.command == "get":
        job = queue.get(args.job_id)
        if job is None:
            parser.error("Job not found")
        print(json.dumps(job, indent=2))

if __name__ == "__main__":
    main()
