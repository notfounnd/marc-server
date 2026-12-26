import assert from "node:assert/strict";
import test from "node:test";
import {
  LEAVE_READ_GAP_MS,
  LEAVE_WINDOW_MS,
  PROBE_TIMEOUT_MS,
  probeOpaqueShim,
  type OpaqueProbeResult
} from "../src/daemon/codex-opaque-probe.js";
import {
  SHIM,
  NATIVE_A,
  NATIVE_C,
  tableRows,
  START_OVERRIDE_BY_PID,
  setupOf,
  childOf,
  portsOf,
  NATIVES_ONLY,
  probeWith,
  type Setup
} from "./daemon-codex-opaque-probe-fixtures.js";
import { waitUntil } from "./wait-until.js";

test("the probe answers with the one native child of its own tree, not a native of another install", async () => {
  const setup = setupOf();
  const result = await probeWith(setup);
  assert.deepEqual(result, { status: "found", nativePath: NATIVE_A });
});

test("the probe starts the shim as app-server over stdio, with a temporary cwd and a disposable CODEX_HOME", async () => {
  const setup = setupOf();
  await probeWith(setup);
  const [start] = setup.spawned;
  assert.deepEqual(start.args, ["app-server", "--listen", "stdio://"]);
  assert.equal(start.options.cwd, "C:\\tmp\\marc-codex-probe-1");
  assert.equal(
    (start.options.env as Record<string, string>).CODEX_HOME,
    "C:\\tmp\\marc-codex-probe-1\\codex-home"
  );
  assert.equal(start.options.shell, false);
});
test("the disposable CODEX_HOME exists before the shim starts, so a shim that writes its state never meets a missing folder", async () => {
  const setup = setupOf();
  await probeWith(setup);
  assert.deepEqual(setup.order.slice(0, 2), [
    "makedir C:\\tmp\\marc-codex-probe-1\\codex-home",
    "spawn"
  ]);
  assert.deepEqual(setup.made, ["C:\\tmp\\marc-codex-probe-1\\codex-home"]);
});
test("a disposable CODEX_HOME that cannot be created fails the probe before any shim starts, and the temporary root is still removed", async () => {
  const setup = setupOf();
  setup.makeDirOutcome = "denied";
  const result = await probeWith(setup);
  assert.deepEqual(result, {
    status: "diagnostic",
    code: "probe_failed",
    detail: "the disposable CODEX_HOME folder could not be created"
  });
  assert.deepEqual(setup.spawned, []);
  assert.deepEqual(setup.removed, ["C:\\tmp\\marc-codex-probe-1"]);
});

test("the probe sends only initialize: no thread, no turn, and no model", async () => {
  const setup = setupOf();
  await probeWith(setup);
  assert.deepEqual(setup.methods, ["initialize"]);
});

test("the temporary folder is removed whatever the outcome", async () => {
  const setup = setupOf();
  await probeWith(setup);
  assert.deepEqual(setup.removed, ["C:\\tmp\\marc-codex-probe-1"]);
});

test("no native child in the tree is ambiguous, and nothing is chosen", async () => {
  const rows = tableRows().filter((row) => row.executablePath !== NATIVE_A);
  const setup = setupOf(rows);
  const result = await probeWith(setup);
  assert.equal(result.status, "diagnostic");
  assert.equal((result as { code?: string }).code, "probe_ambiguous");
});

test("two distinct native children in the tree are ambiguous", async () => {
  const rows = [
    ...tableRows(),
    { pid: 1004, ppid: 1002, startedAt: 115, executablePath: NATIVE_C }
  ];
  const setup = setupOf(rows);
  const result = await probeWith(setup);
  assert.equal((result as { code?: string }).code, "probe_ambiguous");
});

test("a native child whose start instant changes between the two readings is not stable, so it is ambiguous", async () => {
  const setup = setupOf();
  setup.onRead = () => {
    setup.rows = setup.rows.map((row) => ({
      ...row,
      ...START_OVERRIDE_BY_PID[row.pid]
    }));
  };
  const result = await probeWith(setup);
  assert.equal((result as { code?: string }).code, "probe_ambiguous");
  // Two readings for the native check, and one more after the stream closes to see the tree leave.
  assert.equal(setup.readings, 3);
});

test("a leftover process after the stream closes is ended by its verified pid, and a found native stays found", async () => {
  const setup = setupOf();
  const child = childOf(setup, "answers", 1000, () => undefined);
  const outcome = probeOpaqueShim(
    {
      shimPath: SHIM,
      platform: "win32",
      env: {},
      isNative: NATIVES_ONLY
    },
    portsOf(setup, child)
  );
  const closing = await timerOf(setup, LEAVE_WINDOW_MS, 1);
  const gap = await timerOf(setup, LEAVE_READ_GAP_MS, 1);
  closing.fire();
  gap.fire();
  const result: OpaqueProbeResult = await outcome;
  assert.deepEqual(result, { status: "found", nativePath: NATIVE_A });
  assert.deepEqual(setup.killedPids, [1001, 1002, 1003]);
});

test("without a native, a leftover is ended by its verified pid and reported as probe_tree_left", async () => {
  const setup = setupOf(tableRows().filter((row) => row.pid !== 1003));
  const child = childOf(setup, "answers", 1000, () => undefined);
  const outcome = probeOpaqueShim(
    {
      shimPath: SHIM,
      platform: "win32",
      env: {},
      isNative: NATIVES_ONLY
    },
    portsOf(setup, child)
  );
  const closing = await timerOf(setup, LEAVE_WINDOW_MS, 1);
  const gap = await timerOf(setup, LEAVE_READ_GAP_MS, 1);
  closing.fire();
  gap.fire();
  assert.deepEqual(await outcome, {
    status: "diagnostic",
    code: "probe_tree_left",
    detail: "2 probe processes were still running after the stream closed"
  });
  assert.deepEqual(setup.killedPids, [1001, 1002]);
});

test("a row whose start instant is older than its parent is neither observed nor ended, even under a live tree", async () => {
  const setup = setupOf([
    ...tableRows(),
    { pid: 1009, ppid: 1000, startedAt: 50, executablePath: NATIVE_C },
    { pid: 1010, ppid: 1003, startedAt: 100, executablePath: NATIVE_C }
  ]);
  const child = childOf(setup, "answers", 1000, () => undefined);
  const outcome = probeOpaqueShim(
    {
      shimPath: SHIM,
      platform: "win32",
      env: {},
      isNative: NATIVES_ONLY
    },
    portsOf(setup, child)
  );
  const closing = await timerOf(setup, LEAVE_WINDOW_MS, 1);
  const gap = await timerOf(setup, LEAVE_READ_GAP_MS, 1);
  closing.fire();
  gap.fire();
  assert.deepEqual(await outcome, { status: "found", nativePath: NATIVE_A });
  assert.deepEqual(setup.killedPids, [1001, 1002, 1003]);
});

/** The n-th timer of one length the probe registers, waiting until the probe has registered it. */
async function timerOf(
  setup: Setup,
  ms: number,
  n: number
): Promise<{ fire: () => void }> {
  await waitUntil(
    () => setup.timers.filter((timer) => timer.ms === ms).length >= n,
    { describe: () => `timer ${n} of ${ms} ms` }
  );
  return setup.timers.filter((timer) => timer.ms === ms)[n - 1];
}

/** A probe whose root exits when its stream closes, and whose descendants stay in the table until a test removes them. */
function probeLeaving(setup: Setup): Promise<OpaqueProbeResult> {
  const child = childOf(setup, "answers", 1000, () => {
    setup.rows = setup.rows.filter((row) => row.pid !== 1000);
  });
  return probeOpaqueShim(
    {
      shimPath: SHIM,
      platform: "win32",
      env: {},
      isNative: NATIVES_ONLY
    },
    portsOf(setup, child)
  );
}

test("descendants still present at the first reading after the stream closes, and gone at the next, are not leftovers", async () => {
  const setup = setupOf();
  const outcome = probeLeaving(setup);
  const gap = await timerOf(setup, LEAVE_READ_GAP_MS, 1);
  setup.rows = setup.rows.filter(
    (row) => ![1001, 1002, 1003].includes(row.pid)
  );
  gap.fire();
  assert.deepEqual(await outcome, { status: "found", nativePath: NATIVE_A });
  assert.deepEqual(setup.killedPids, []);
  assert.equal(setup.readings, 4);
});

test("a slow leftover with a found native returns found, after the leave window ends its verified pid", async () => {
  const setup = setupOf();
  const outcome = probeLeaving(setup);
  const closing = await timerOf(setup, LEAVE_WINDOW_MS, 1);
  const gap = await timerOf(setup, LEAVE_READ_GAP_MS, 1);
  closing.fire();
  gap.fire();
  assert.deepEqual(await outcome, { status: "found", nativePath: NATIVE_A });
  assert.deepEqual(setup.killedPids, [1001, 1002, 1003]);
  assert.equal(setup.readings, 4);
});

test("when the window ends, only the rows still present are ended, and a found native stays found; a row that left in time is not touched", async () => {
  const setup = setupOf();
  const outcome = probeLeaving(setup);
  const closing = await timerOf(setup, LEAVE_WINDOW_MS, 1);
  const firstGap = await timerOf(setup, LEAVE_READ_GAP_MS, 1);
  setup.rows = setup.rows.filter((row) => row.pid !== 1001);
  firstGap.fire();
  const secondGap = await timerOf(setup, LEAVE_READ_GAP_MS, 2);
  closing.fire();
  secondGap.fire();
  assert.deepEqual(await outcome, { status: "found", nativePath: NATIVE_A });
  assert.deepEqual(setup.killedPids, [1002, 1003]);
});

test("a shim that never answers is ended at the probe's time limit, with its tree", async () => {
  const setup = setupOf();
  const child = childOf(setup, "silent", 1000, () => undefined);
  const outcome = probeOpaqueShim(
    {
      shimPath: SHIM,
      platform: "win32",
      env: {},
      isNative: NATIVES_ONLY
    },
    portsOf(setup, child)
  );
  await setup.timerRegistered.promise;
  const [probeTimer] = setup.timers.filter(
    (timer) => timer.ms === PROBE_TIMEOUT_MS
  );
  (probeTimer as { fire: () => void }).fire();
  const result = await outcome;
  assert.equal((result as { code?: string }).code, "probe_timeout");
  assert.deepEqual(setup.killed, [1000]);
});
