import fs from "node:fs/promises";
import path from "node:path";
import { TOKEN } from "./daemon-session-http-fixtures.js";
import type { TurnThread } from "./daemon-supervision-turn-fixtures.js";
import { waitUntil } from "./wait-until.js";

/** The deadline notice of a run, read with the daemon token as the MCP process reads it. */
export async function noticeOf(
  thread: TurnThread,
  runId: string
): Promise<{ status: number; text: string }> {
  const response = await fetch(
    new URL(
      `/api/supervision/runs/${encodeURIComponent(runId)}/notice`,
      thread.daemon.baseUrl
    ),
    { headers: { authorization: `Bearer ${TOKEN}` } }
  );
  return { status: response.status, text: await response.text() };
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Waits until the process is gone. A process that never leaves is the test's failure. */
export async function waitUntilGone(pid: number): Promise<void> {
  await waitUntil(() => !isAlive(pid), {
    timeoutMs: 10_000,
    intervalMs: 50,
    describe: () => `the exit of process ${pid}`
  });
}

/** Reads the grandchild pid the ignore scenario writes after its launch, polling until the file has it. */
export async function grandchildPidOf(thread: TurnThread): Promise<number> {
  const file = path.join(thread.daemon.dataDir, "grandchild.pid");
  await waitUntil(
    async () => (await fs.readFile(file, "utf8").catch(() => "")) !== "",
    {
      timeoutMs: 10_000,
      intervalMs: 25,
      describe: () => "the grandchild pid"
    }
  );
  return Number(await fs.readFile(file, "utf8"));
}
