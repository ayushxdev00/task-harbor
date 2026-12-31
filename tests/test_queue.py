import tempfile
import unittest
from pathlib import Path
from taskharbor import JobQueue


class JobQueueTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.queue = JobQueue(Path(self.tmp.name) / "jobs.db")

    def tearDown(self):
        self.tmp.cleanup()

    def test_enqueue_and_claim(self):
        job_id = self.queue.enqueue("send_email", {"to": "demo@example.com"})
        job = self.queue.claim()
        self.assertEqual(job["id"], job_id)
        self.assertEqual(job["status"], "running")
        self.assertEqual(job["attempts"], 1)

    def test_success_lifecycle(self):
        job_id = self.queue.enqueue("report")
        self.queue.claim()
        self.queue.complete(job_id, {"ok": True})
        self.assertEqual(self.queue.get(job_id)["status"], "succeeded")
        self.assertEqual(self.queue.get(job_id)["result"], {"ok": True})

    def test_retry_then_fail(self):
        job_id = self.queue.enqueue("unstable", max_attempts=2)
        self.queue.claim()
        self.queue.fail(job_id, "temporary")
        self.assertEqual(self.queue.get(job_id)["status"], "queued")
        self.queue.claim()
        self.queue.fail(job_id, "still broken")
        self.assertEqual(self.queue.get(job_id)["status"], "failed")

    def test_empty_queue(self):
        self.assertIsNone(self.queue.claim())

if __name__ == "__main__":
    unittest.main()
