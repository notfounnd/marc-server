// Helpers for the tests that start real processes: the fake Codex fixture, the operating system's process table, the
// record the fixture writes, and the log of the methods a host received. The fixture stands in for the CLI, so these
// tests never start the user's Codex.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ProcessRow } from "../src/core/process-table.js";
import type { CodexHostLaunchPort } from "../src/daemon/codex-host-launch.js";
import { OS_PROCESS_TABLE } from "../src/daemon/process-table-os.js";
import { waitUntil as waitForCondition } from "./wait-until.js";

export const FAKE_CODEX = fileURLToPath(
  new URL("./fixtures/codex-host-fake-codex.mjs", import.meta.url)
);

/** What the fake host wrote when it started: its arguments, its pid and its grandchild's pid. */
export type FakeHostRecord = {
  args: string[];
  host: number;
  grandchild: number;
};

/** One method a host received, and the thread it named when there was one. */
export type HostLogEntry = { method: string; threadId?: string };

/** A process as the operating system's table lists it while it runs: its pid and the time it started. */
export type ProcessIdentity = { pid: number; startedAt: number };

/** The row of a pid in the operating system's table. The table must be readable for this to mean anything. */
async function rowOf(pid: number): Promise<ProcessRow | undefined> {
  const table = await OS_PROCESS_TABLE.list();
  assert.equal(table.status, "available");
  const rows = (table as { rows: ProcessRow[] }).rows;
  return rows.find((row) => row.pid === pid);
}

/** The identity of a process that is listed now. A pid can be reused, so only the start time tells two processes apart. */
export async function identityOf(pid: number): Promise<ProcessIdentity> {
  const startedAt = (await rowOf(pid))?.startedAt;
  assert.equal(
    typeof startedAt,
    "number",
    `pid ${pid} is not listed with its start time`
  );
  return { pid, startedAt: startedAt as number };
}

/**
 * The identities of a fake host and its grandchild. Read them while both run: once a process exits, the table no
 * longer lists it, and its identity cannot be read anymore.
 */
export async function identitiesOf(
  record: FakeHostRecord
): Promise<{ host: ProcessIdentity; grandchild: ProcessIdentity }> {
  return {
    host: await identityOf(record.host),
    grandchild: await identityOf(record.grandchild)
  };
}

/** Whether the process of an identity is still listed: the same pid with the same start time. */
export async function isListed(identity: ProcessIdentity): Promise<boolean> {
  const row = await rowOf(identity.pid);
  return row?.startedAt === identity.startedAt;
}

/** Waits until the process of an identity leaves the table, through the shared helper. */
export async function waitUntilGone(
  identity: ProcessIdentity
): Promise<boolean> {
  await waitForCondition(async () => !(await isListed(identity)), {
    timeoutMs: 20_000,
    intervalMs: 250,
    describe: () => `The process ${identity.pid}`
  });
  return true;
}

/** Waits until a condition holds, through the shared helper. A condition that never holds fails the test. */
export async function waitUntil(
  check: () => boolean | Promise<boolean>
): Promise<boolean> {
  await waitForCondition(check, {
    timeoutMs: 20_000,
    intervalMs: 100,
    describe: () => "The condition"
  });
  return true;
}

/** Waits for the fake host to write its record, then reads it. */
export async function readFakeRecord(file: string): Promise<FakeHostRecord> {
  await waitForCondition(() => fs.existsSync(file), {
    timeoutMs: 10_000,
    intervalMs: 100,
    describe: () => `The fake host record ${file}`
  });
  return JSON.parse(fs.readFileSync(file, "utf8")) as FakeHostRecord;
}

/** The methods the hosts of one data directory received, in order. A missing log is an empty list. */
export function readHostLog(dataDir: string): HostLogEntry[] {
  const file = path.join(dataDir, "host.log");
  return [file]
    .filter((candidate) => fs.existsSync(candidate))
    .flatMap((candidate) => fs.readFileSync(candidate, "utf8").split("\n"))
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as HostLogEntry);
}

/** The number of times a method was received, optionally for one thread. */
export function countOf(
  log: readonly HostLogEntry[],
  method: string,
  threadId?: string
): number {
  return log.filter(
    (entry) =>
      entry.method === method &&
      (threadId === undefined || entry.threadId === threadId)
  ).length;
}

/**
 * A launch port that starts the fake Codex with the node binary. The hosts of one data directory share its record,
 * state and log files; `extraEnv` sets the fixture's per-test modes, such as the trust answer.
 */
export function fakeLaunchOf(
  dataDir: string,
  extraEnv: Record<string, string> = {}
): CodexHostLaunchPort {
  return {
    resolve: async (root) => ({
      status: "ready",
      native: { nativePath: "codex", packageEnv: {} },
      launch: {
        command: process.execPath,
        leading: [FAKE_CODEX],
        cwd: root,
        env: {
          ...process.env,
          FAKE_HOST_RECORD: path.join(dataDir, "fake-host.json"),
          FAKE_STATE: path.join(dataDir, "state.json"),
          FAKE_HOST_LOG: path.join(dataDir, "host.log"),
          ...extraEnv
        } as Record<string, string>
      }
    })
  };
}
