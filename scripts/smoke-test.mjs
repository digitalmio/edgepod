import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const playground = path.join(repoRoot, "playground");
const port = 8990;
const baseUrl = `http://127.0.0.1:${port}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const readApiKey = async () => {
  const configPath = path.join(playground, "edgepod", "wrangler.json");
  const config = JSON.parse(await fs.readFile(configPath, "utf-8"));
  const apiKey = config?.vars?.EDGEPOD_API_KEY;

  if (typeof apiKey !== "string" || apiKey.length === 0) {
    throw new Error("Could not read EDGEPOD_API_KEY from playground/edgepod/wrangler.json");
  }

  return apiKey;
};

const killTree = (child, signal) => {
  if (!child.pid) return;

  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }

  try {
    process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
};

const waitForHealth = async () => {
  const deadline = Date.now() + 45_000;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/_edgepod/health`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }

    await sleep(500);
  }

  throw new Error(`Worker did not become healthy at ${baseUrl}/_edgepod/health within 45s`);
};

const callGetUsers = async (apiKey) => {
  const response = await fetch(`${baseUrl}/rpc/getUsers`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Edgepod-Key": apiKey,
    },
    body: "{}",
    signal: AbortSignal.timeout(30_000),
  });

  const body = await response.json();
  if (!response.ok || body?.success !== true) {
    throw new Error(`RPC smoke test failed (${response.status}): ${JSON.stringify(body)}`);
  }
};

const child = spawn(
  "pnpm",
  [
    "--filter",
    "playground",
    "exec",
    "wrangler",
    "dev",
    "-c",
    "edgepod/wrangler.json",
    "--port",
    String(port),
  ],
  {
    cwd: repoRoot,
    detached: process.platform !== "win32",
    env: {
      ...process.env,
      CI: "1",
      WRANGLER_SEND_METRICS: "false",
    },
    stdio: "inherit",
  },
);

let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;

  killTree(child, "SIGTERM");
  setTimeout(() => killTree(child, "SIGKILL"), 5_000).unref();
};

process.once("SIGINT", () => {
  stop();
  process.exit(130);
});
process.once("SIGTERM", () => {
  stop();
  process.exit(143);
});

child.once("exit", (code) => {
  if (!stopping && code !== 0) {
    console.error(`wrangler dev exited unexpectedly with code ${code}`);
    process.exit(1);
  }
});

try {
  const apiKey = await readApiKey();
  await waitForHealth();
  await callGetUsers(apiKey);
  console.log("Smoke test passed.");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  stop();
}
