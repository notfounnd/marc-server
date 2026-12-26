import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { CodexResolution } from "../src/daemon/codex-resolver.js";
import type { CodexResolverPort } from "../src/daemon/codex-resolver.js";
import {
  createCodexQueuePort,
  QUEUE_TIMEOUT_MS,
  RUN_QUEUE_COMMAND,
  type QueueCommandRun
} from "../src/daemon/codex-queue-command.js";

const WORKSPACE = "C:/Projetos/fixture";
const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a7d";
const TEXT =
  "New message from codex-architect in thread marc://$thread-1: marc://#message-1.\nSecond line with spaces";
const EXECUTABLE = "C:/Users/dev/codex/codex.exe";

type Run = { file: string; args: readonly string[]; timeoutMs: number };

function resolverOf(resolution: CodexResolution): CodexResolverPort {
  return { resolve: async () => resolution };
}

const RESOLVED: CodexResolution = {
  status: "resolved",
  nativePath: EXECUTABLE,
  origin: "test",
  packageEnv: {}
};

/** A run that records its call and answers the given exit verdict, without starting any process. */
function runOf(answer: boolean, calls: Run[]): QueueCommandRun {
  return async (file, args, timeoutMs) => {
    calls.push({ file, args, timeoutMs });
    return answer;
  };
}

test("the queue runs the resolved executable with the exact arguments and the timeout", async () => {
  const calls: Run[] = [];
  const port = createCodexQueuePort(resolverOf(RESOLVED), runOf(true, calls));
  const accepted = await port.deliver(WORKSPACE, NATIVE, TEXT);
  assert.equal(accepted, true);
  assert.deepEqual(calls, [
    {
      file: EXECUTABLE,
      args: ["queue", "--thread", NATIVE, "--message", TEXT],
      timeoutMs: QUEUE_TIMEOUT_MS
    }
  ]);
});

test("the queue timeout is thirty seconds", () => {
  assert.equal(QUEUE_TIMEOUT_MS, 30_000);
});

test("a non-zero exit or a timeout is not accepted", async () => {
  const calls: Run[] = [];
  const port = createCodexQueuePort(resolverOf(RESOLVED), runOf(false, calls));
  assert.equal(await port.deliver(WORKSPACE, NATIVE, TEXT), false);
  assert.equal(calls.length, 1);
});

/** Whether a process with this id still exists, as the operating system reports it to this process. */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** A fresh folder for the pid file of one real-process test, removed by that test. */
function scratchOf(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "marc-queue-run-"));
}

test("the real run accepts a child that exits 0", async () => {
  const accepted = await RUN_QUEUE_COMMAND(
    process.execPath,
    ["-e", "process.exit(0)"],
    10_000
  );
  assert.equal(accepted, true);
});

test("the real run refuses a child that exits 1", async () => {
  const accepted = await RUN_QUEUE_COMMAND(
    process.execPath,
    ["-e", "process.exit(1)"],
    10_000
  );
  assert.equal(accepted, false);
});

test("the real run kills a child that outlives the timeout, refuses it, and leaves no live child", async () => {
  const dir = await scratchOf();
  try {
    const pidFile = path.join(dir, "pid.txt");
    const script = `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`;
    const accepted = await RUN_QUEUE_COMMAND(
      process.execPath,
      ["-e", script],
      3_000
    );
    const pid = Number(await fs.readFile(pidFile, "utf8"));
    assert.equal(accepted, false);
    assert.equal(isAlive(pid), false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

/** The grandchild of the regression: it lives a while and inherits the stdio of the child that started it. */
const GRANDCHILD = "setTimeout(function () {}, 5000)";
/** Windows starts it through cmd.exe, as a launcher shim does; elsewhere a direct child inherits the stdio too. */
const LAUNCHER: Record<string, { file: string; args: string[] }> = {
  win32: { file: "cmd.exe", args: ["/c", process.execPath, "-e", GRANDCHILD] }
};
const DIRECT = { file: process.execPath, args: ["-e", GRANDCHILD] };

test("a child that exits 0 while a grandchild still lives is accepted at once, not at the timeout", async () => {
  const launcher = LAUNCHER[process.platform] ?? DIRECT;
  // The child starts the grandchild, stays up 500 ms so the grandchild takes its inherited stdio, then exits 0.
  const script = `require("node:child_process").spawn(${JSON.stringify(launcher.file)}, ${JSON.stringify(launcher.args)}, { stdio: "inherit", windowsHide: true }); setTimeout(() => process.exit(0), 500);`;
  const started = Date.now();
  const accepted = await RUN_QUEUE_COMMAND(
    process.execPath,
    ["-e", script],
    20_000
  );
  const elapsed = Date.now() - started;
  assert.equal(accepted, true);
  assert.ok(elapsed < 4_000, `took ${elapsed} ms`);
});

test("an executable the resolver cannot find runs nothing and is not accepted", async () => {
  const calls: Run[] = [];
  const unresolved: CodexResolution = {
    status: "diagnostic",
    detail: "no codex candidate exists"
  };
  const port = createCodexQueuePort(resolverOf(unresolved), runOf(true, calls));
  assert.equal(await port.deliver(WORKSPACE, NATIVE, TEXT), false);
  assert.deepEqual(calls, []);
});
