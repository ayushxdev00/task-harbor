"""A small persistent SQLite-backed background job queue."""
from __future__ import annotations

import json
import sqlite3
import time
import uuid
from pathlib import Path
from typing import Any


class JobQueue:
    def __init__(self, database: str | Path = "taskharbor.db") -> None:
        self.database = str(database)
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.database, timeout=10)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout = 10000")
        return conn

    def _initialize(self) -> None:
        with self._connect() as conn:
            conn.execute("""CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY, name TEXT NOT NULL, payload TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('queued','running','succeeded','failed')),
                attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL,
                result TEXT, error TEXT, created_at REAL NOT NULL, updated_at REAL NOT NULL
            )""")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_jobs_status_created ON jobs(status, created_at)")

    def enqueue(self, name: str, payload: dict[str, Any] | None = None, max_attempts: int = 3) -> str:
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Job name must be a non-empty string")
        if max_attempts < 1:
            raise ValueError("max_attempts must be at least 1")
        job_id, now = str(uuid.uuid4()), time.time()
        with self._connect() as conn:
            conn.execute("INSERT INTO jobs(id,name,payload,status,max_attempts,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",
                         (job_id, name.strip(), json.dumps(payload or {}), "queued", max_attempts, now, now))
        return job_id

    def claim(self) -> dict[str, Any] | None:
        """Atomically claim the oldest queued job, preventing double claims."""
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT * FROM jobs WHERE status='queued' ORDER BY created_at LIMIT 1").fetchone()
            if row is None:
                return None
            now = time.time()
            changed = conn.execute("UPDATE jobs SET status='running', attempts=attempts+1, updated_at=? WHERE id=? AND status='queued'",
                                   (now, row["id"])).rowcount
            if changed != 1:
                return None
            return self._decode(conn.execute("SELECT * FROM jobs WHERE id=?", (row["id"],)).fetchone())

    def complete(self, job_id: str, result: Any = None) -> None:
        self._set_terminal(job_id, "succeeded", result=json.dumps(result))

    def fail(self, job_id: str, error: str) -> None:
        with self._connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT attempts,max_attempts,status FROM jobs WHERE id=?", (job_id,)).fetchone()
            if row is None:
                raise KeyError(job_id)
            if row["status"] != "running":
                raise ValueError("Only running jobs can be failed")
            status = "queued" if row["attempts"] < row["max_attempts"] else "failed"
            conn.execute("UPDATE jobs SET status=?,error=?,updated_at=? WHERE id=?",
                         (status, str(error), time.time(), job_id))

    def _set_terminal(self, job_id: str, status: str, result: str | None = None) -> None:
        with self._connect() as conn:
            cur = conn.execute("UPDATE jobs SET status=?,result=?,error=NULL,updated_at=? WHERE id=? AND status='running'",
                               (status, result, time.time(), job_id))
            if cur.rowcount == 0:
                if conn.execute("SELECT 1 FROM jobs WHERE id=?", (job_id,)).fetchone() is None:
                    raise KeyError(job_id)
                raise ValueError("Only running jobs can be completed")

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
            return self._decode(row) if row else None

    def list_jobs(self, status: str | None = None) -> list[dict[str, Any]]:
        if status and status not in {"queued", "running", "succeeded", "failed"}:
            raise ValueError("Invalid status")
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM jobs" + (" WHERE status=?" if status else "") + " ORDER BY created_at DESC",
                                (status,) if status else ()).fetchall()
            return [self._decode(row) for row in rows]

    @staticmethod
    def _decode(row: sqlite3.Row) -> dict[str, Any]:
        data = dict(row)
        data["payload"] = json.loads(data["payload"])
        data["result"] = json.loads(data["result"]) if data["result"] is not None else None
        return data
