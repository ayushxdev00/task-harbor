const API_URL = (process.env.TASKHARBOR_API_URL || "https://task-harbor-ak2303245-1081.vercel.app").replace(/\/$/, "");
const TOKEN = process.env.WORKER_API_TOKEN;
const WORKER_ID = process.env.WORKER_ID || `taskharbor-worker-${process.pid}`;
const POLL_MS = Math.max(500, Number(process.env.WORKER_POLL_MS) || 3000);
const ONCE = process.argv.includes("--once");

if (!TOKEN) {
  console.error("WORKER_API_TOKEN is required. Set it in your local environment; never put it in source code.");
  process.exit(1);
}

async function workerRequest(body) {
  const response = await fetch(`${API_URL}/api/worker`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKEN}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Worker API returned HTTP ${response.status}`);
  }
  return data;
}

// This starter handler demonstrates the queue lifecycle. Replace it with
// application-specific work when adding real job types.
async function processJob(job) {
  return {
    processed: true,
    handler: "taskharbor-demo-handler",
    message: "The demo worker claimed and processed this job.",
    input_received: Boolean(job.payload),
  };
}

async function runOne() {
  const claimed = await workerRequest({ action: "claim", worker_id: WORKER_ID });
  const job = claimed.job;

  if (!job) {
    console.log("Queue is empty; no job claimed.");
    return false;
  }

  console.log(`Claimed job ${job.id} (${job.name})`);

  try {
    const result = await processJob(job);
    await workerRequest({ action: "complete", id: job.id, result });
    console.log(`Completed job ${job.id} successfully.`);
  } catch (error) {
    console.error(`Job ${job.id} failed:`, error.message);
    try {
      await workerRequest({ action: "fail", id: job.id, error: error.message });
    } catch (failError) {
      console.error("Could not report job failure:", failError.message);
      throw failError;
    }
  }

  return true;
}

async function main() {
  console.log(`TaskHarbor worker started for ${API_URL} as ${WORKER_ID}`);
  if (ONCE) {
    await runOne();
    return;
  }

  while (true) {
    try {
      await runOne();
    } catch (error) {
      console.error("Worker cycle failed:", error.message);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

main().catch((error) => {
  console.error("Worker stopped:", error.message);
  process.exitCode = 1;
});
